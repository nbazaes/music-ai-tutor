"""Decoupled FastAPI REST backend for Music AI Tutor (web & mobile clients)."""

from __future__ import annotations

import inspect
import os
import threading
from collections.abc import Callable
from pathlib import Path

from fastapi import APIRouter, FastAPI, File, Form, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from music_tutor.cache import DEFAULT_CACHE_DIR
from music_tutor.models import SongAnalysis
from music_tutor.pipeline.chords import ChordBackend
from music_tutor.pipeline.runner import analyze_song
from music_tutor.settings import (
    AnalysisProfile,
    PublicSettings,
    SettingsStore,
    SettingsUpdate,
    detect_hardware,
)
from music_tutor.storage import JobStatus, SongStore, SongSummary
from music_tutor.tutor import (
    ChatMessage,
    GeminiMusicTutor,
    MultiProviderMusicTutor,
    TutorAPIError,
    TutorResponse,
)

API_VERSION = "0.3.0"
API_PREFIX = "/api/v1"
MAX_UPLOAD_BYTES = 100 * 1024 * 1024  # 100 MB
DEFAULT_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]


class ApiInfoResponse(BaseModel):
    """Discovery metadata returned at the API root."""

    name: str
    version: str
    api_prefix: str
    docs_url: str
    openapi_url: str


class HealthResponse(BaseModel):
    """Backend health, hardware capabilities, and active LLM availability."""

    status: str
    version: str
    model: str
    gemini_configured: bool
    provider: str = "gemini"
    llm_configured: bool = False
    analysis_profile: AnalysisProfile = "max"
    device: str = "auto"
    detected_device: str = "cpu"
    gpu_name: str | None = None


class UpdateBarChordRequest(BaseModel):
    user_chord: str | None = None


class UpdateKeyRequest(BaseModel):
    key: str = Field(..., min_length=1, max_length=32)


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)
    start_bar: int | None = Field(default=None, ge=1)
    end_bar: int | None = Field(default=None, ge=1)
    history: list[ChatMessage] = Field(default_factory=list)
    override_key: str | None = None


def _resolve_cors_origins(explicit_origins: list[str] | None) -> list[str]:
    if explicit_origins is not None:
        return explicit_origins
    env_val = os.environ.get("CORS_ORIGINS", "").strip()
    if not env_val:
        return list(DEFAULT_CORS_ORIGINS)
    if env_val == "*":
        return ["*"]
    return [origin.strip() for origin in env_val.split(",") if origin.strip()]


def create_app(
    *,
    store: SongStore | None = None,
    settings_store: SettingsStore | None = None,
    tutor: GeminiMusicTutor | MultiProviderMusicTutor | None = None,
    analyzer: Callable[..., SongAnalysis] | None = None,
    cache_root: Path = DEFAULT_CACHE_DIR,
    cors_origins: list[str] | None = None,
) -> FastAPI:
    """Create and configure the decoupled FastAPI REST API application."""
    app = FastAPI(
        title="Music AI Tutor API",
        version=API_VERSION,
        description=(
            "API REST desacoplada para análisis armónico por compás, reproducción de audio "
            "con soporte HTTP Range y tutor de armonía multi-LLM. Lista para clientes web y móviles."
        ),
    )

    allowed_origins = _resolve_cors_origins(cors_origins)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Range", "Accept-Ranges", "Content-Length"],
    )

    song_store = store or SongStore(root_dir=cache_root / "web_songs")
    cfg_store = settings_store or SettingsStore(root_dir=cache_root)
    injected_tutor = tutor
    run_analyzer = analyzer or analyze_song
    analysis_lock = threading.Semaphore(1)

    @app.get("/", response_model=ApiInfoResponse, tags=["system"])
    def root_info() -> ApiInfoResponse:
        return ApiInfoResponse(
            name="Music AI Tutor API",
            version=API_VERSION,
            api_prefix=API_PREFIX,
            docs_url="/docs",
            openapi_url="/openapi.json",
        )

    api = APIRouter(prefix=API_PREFIX)

    @api.get("/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        detected_device, gpu_name = detect_hardware()
        pub = cfg_store.get_public_settings()
        if injected_tutor is not None:
            model = injected_tutor.model
            provider = getattr(injected_tutor, "provider", "gemini")
            configured = bool(
                getattr(injected_tutor, "api_key", "") or os.environ.get("GEMINI_API_KEY")
            )
        else:
            provider, model, _, api_key = cfg_store.get_active_llm()
            configured = bool(api_key) or provider == "openai_compatible"
        return HealthResponse(
            status="ok",
            version=API_VERSION,
            model=model,
            gemini_configured=configured,
            provider=provider,
            llm_configured=configured,
            analysis_profile=pub.analysis_profile,
            device=pub.device,
            detected_device=detected_device,
            gpu_name=gpu_name,
        )

    @api.get("/settings", response_model=PublicSettings, tags=["settings"])
    def get_settings() -> PublicSettings:
        return cfg_store.get_public_settings()

    @api.put("/settings", response_model=PublicSettings, tags=["settings"])
    def put_settings(payload: SettingsUpdate) -> PublicSettings:
        return cfg_store.update_settings(payload)

    @api.get("/songs", response_model=list[SongSummary], tags=["songs"])
    def list_songs() -> list[SongSummary]:
        return song_store.list_songs()

    def _run_analysis_worker(
        song_id: str,
        filename: str,
        audio_path: Path,
        chord_backend: ChordBackend,
        override_key: str | None,
        profile: AnalysisProfile,
    ) -> None:
        try:
            def _on_progress(msg: str) -> None:
                song_store.set_status(
                    JobStatus(
                        song_id=song_id,
                        filename=filename,
                        status="running",
                        progress=msg,
                    )
                )

            with analysis_lock:
                _on_progress("Iniciando análisis...")
                kwargs: dict[str, object] = {
                    "audio_path": audio_path,
                    "chord_backend": chord_backend,
                    "cache_root": cache_root,
                    "use_cache": True,
                    "override_key": override_key,
                    "on_progress": _on_progress,
                }
                try:
                    sig = inspect.signature(run_analyzer)
                    if "profile" in sig.parameters:
                        kwargs["profile"] = profile
                    if "device" in sig.parameters:
                        kwargs["device"] = cfg_store.get_device()
                except (TypeError, ValueError):
                    pass

                analysis = run_analyzer(**kwargs)
                # Keep uploaded original filename and hashed song_id aligned
                aligned = analysis.model_copy(update={"song_id": song_id, "filename": filename})
                song_store.save_analysis(aligned)
                song_store.set_status(
                    JobStatus(
                        song_id=song_id,
                        filename=filename,
                        status="ready",
                        progress="Análisis completado.",
                    )
                )
        except Exception as exc:
            song_store.set_status(
                JobStatus(
                    song_id=song_id,
                    filename=filename,
                    status="error",
                    progress="Error durante el análisis.",
                    error=str(exc),
                )
            )

    @api.post("/songs", status_code=202, response_model=JobStatus, tags=["songs"])
    async def upload_song(
        file: UploadFile = File(...),
        chord_backend: ChordBackend = Form("cqt"),
        override_key: str | None = Form(None),
        profile: AnalysisProfile | None = Form(None),
    ) -> JobStatus:
        filename = file.filename or "audio.wav"
        content = await file.read()
        if len(content) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="El archivo supera el límite de 100 MB.")

        try:
            song_id, audio_path = song_store.save_upload(filename, content)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        existing = song_store.get_analysis(song_id)
        if existing is not None and not override_key:
            ready = JobStatus(
                song_id=song_id,
                filename=existing.filename,
                status="ready",
                progress="Cargado desde caché local.",
            )
            song_store.set_status(ready)
            return ready

        queued = JobStatus(
            song_id=song_id,
            filename=filename,
            status="queued",
            progress="En cola para análisis...",
        )
        song_store.set_status(queued)

        clean_key = override_key.strip() if override_key and override_key.strip() else None
        effective_profile = profile or cfg_store.get_analysis_profile()
        worker = threading.Thread(
            target=_run_analysis_worker,
            args=(song_id, filename, audio_path, chord_backend, clean_key, effective_profile),
            daemon=True,
        )
        worker.start()
        return queued

    @api.get("/songs/{song_id}/status", response_model=JobStatus, tags=["songs"])
    def get_song_status(song_id: str) -> JobStatus:
        try:
            status = song_store.get_status(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if status is None:
            raise HTTPException(status_code=404, detail="Canción no encontrada.")
        return status

    @api.get("/songs/{song_id}", response_model=SongAnalysis, tags=["analysis"])
    def get_song_analysis(song_id: str) -> SongAnalysis:
        try:
            analysis = song_store.get_analysis(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if analysis is None:
            raise HTTPException(status_code=404, detail="Análisis no disponible todavía.")
        return analysis

    @api.delete("/songs/{song_id}", status_code=204, tags=["songs"])
    def delete_song(song_id: str) -> Response:
        try:
            deleted = song_store.delete_song(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not deleted:
            raise HTTPException(status_code=404, detail="Canción no encontrada.")
        return Response(status_code=204)

    @api.get("/songs/{song_id}/audio", tags=["songs"])
    def get_song_audio(song_id: str) -> FileResponse:
        try:
            audio_path = song_store.get_audio_path(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if audio_path is None:
            raise HTTPException(status_code=404, detail="Archivo de audio no encontrado.")
        return FileResponse(str(audio_path))

    @api.patch("/songs/{song_id}/bars/{bar_number}", response_model=SongAnalysis, tags=["analysis"])
    def patch_bar_chord(
        song_id: str,
        bar_number: int,
        payload: UpdateBarChordRequest,
    ) -> SongAnalysis:
        try:
            return song_store.update_bar_chord(song_id, bar_number, payload.user_chord)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @api.patch("/songs/{song_id}/key", response_model=SongAnalysis, tags=["analysis"])
    def patch_song_key(song_id: str, payload: UpdateKeyRequest) -> SongAnalysis:
        try:
            return song_store.update_song_key(song_id, payload.key)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @api.post("/songs/{song_id}/chat", response_model=TutorResponse, tags=["tutor"])
    def chat_with_tutor(song_id: str, payload: ChatRequest) -> TutorResponse:
        try:
            analysis = song_store.get_analysis(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if analysis is None:
            raise HTTPException(status_code=404, detail="Análisis no encontrado.")

        if injected_tutor is not None:
            active_tutor = injected_tutor
        else:
            provider, model, base_url, api_key = cfg_store.get_active_llm()
            active_tutor = MultiProviderMusicTutor(
                provider=provider,
                model=model,
                api_key=api_key,
                base_url=base_url,
            )

        try:
            return active_tutor.ask(
                analysis,
                payload.question,
                start_bar=payload.start_bar,
                end_bar=payload.end_bar,
                history=payload.history,
                override_key=payload.override_key,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except TutorAPIError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    app.include_router(api)
    return app


app = create_app()

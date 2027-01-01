"""Decoupled FastAPI REST backend for Music AI Tutor (web & mobile clients)."""

from __future__ import annotations

import inspect
import json
import os
import threading
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, FastAPI, File, Form, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from music_tutor.cache import DEFAULT_CACHE_DIR
from music_tutor.exporter import ExportFormat, export_song
from music_tutor.models import SongAnalysis
from music_tutor.mongo_store import MongoSongStore
from music_tutor.pipeline.chords import ChordBackend
from music_tutor.pipeline.runner import analyze_song
from music_tutor.settings import (
    AnalysisProfile,
    PublicSettings,
    SettingsStore,
    SettingsUpdate,
    detect_hardware,
)
from music_tutor.storage import (
    CompositionProject,
    JobStatus,
    SongCategory,
    SongStore,
    SongSummary,
    enrich_analysis_roman_numerals,
)
from music_tutor.tutor import (
    ChatMessage,
    GeminiMusicTutor,
    MultiProviderMusicTutor,
    TutorAPIError,
    TutorResponse,
)

VALID_MIXER_STEMS: tuple[str, ...] = ("vocals", "bass", "drums", "other")
VALID_ALL_STEMS: frozenset[str] = frozenset((*VALID_MIXER_STEMS, "harmonic"))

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
    storage_backend: Literal["local", "mongodb"] = "local"


class StemsResponse(BaseModel):
    """Availability and list of separated Demucs stems for a song."""

    available: bool
    stems: list[str] = Field(default_factory=list)


class UpdateBarChordRequest(BaseModel):
    user_chord: str | None = None


class UpdateKeyRequest(BaseModel):
    key: str = Field(..., min_length=1, max_length=32)


class UpdateSongMetaRequest(BaseModel):
    category: SongCategory | None = None
    project_id: str | None = None


class CreateProjectRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str = Field(default="", max_length=1000)
    goal: str = Field(default="", max_length=500)
    target_key: str | None = Field(default=None, max_length=32)


class UpdateProjectRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    goal: str | None = Field(default=None, max_length=500)
    target_key: str | None = Field(default=None, max_length=32)


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)
    start_bar: int | None = Field(default=None, ge=1)
    end_bar: int | None = Field(default=None, ge=1)
    history: list[ChatMessage] = Field(default_factory=list)
    override_key: str | None = None


class GeneralChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)
    history: list[ChatMessage] = Field(default_factory=list)
    project_id: str | None = None
    include_own_songs: bool = True
    reference_song_ids: list[str] = Field(default_factory=list)


class ChatHistoryResponse(BaseModel):
    """Persisted conversation history for a song, project, or general tutor scope."""

    scope_id: str
    messages: list[ChatMessage] = Field(default_factory=list)


def _infer_progress_stage(message: str) -> tuple[str, int]:
    """Infer a machine-readable stage name and approximate percentage from a pipeline message."""
    low = (message or "").lower()
    if "caché" in low or "completado" in low:
        return "done", 100
    if "paso 4/4" in low or "fusionando" in low:
        return "fusion", 92
    if "tonalidad" in low:
        return "key", 84
    if "basic pitch" in low or "transcribiendo" in low:
        return "notes", 74
    if "paso 3/4" in low or "acordes" in low:
        return "chords", 60
    if "paso 2/4" in low or "tempo" in low or "secciones" in low:
        return "structure", 40
    if "paso 1/4" in low or "demucs" in low or "separando" in low:
        return "separation", 18
    return "starting", 10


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
    store: SongStore | MongoSongStore | None = None,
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

    if store is not None:
        song_store: SongStore | MongoSongStore = store
    else:
        mongo_uri = os.environ.get("MONGODB_URI", "").strip()
        if mongo_uri:
            mongo_db = os.environ.get("MONGODB_DB", "music_ai_tutor").strip() or "music_ai_tutor"
            song_store = MongoSongStore(
                mongo_uri,
                db_name=mongo_db,
                audio_root=cache_root / "web_songs",
            )
        else:
            song_store = SongStore(root_dir=cache_root / "web_songs")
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
            storage_backend=song_store.backend_name,
        )

    @api.get("/settings", response_model=PublicSettings, tags=["settings"])
    def get_settings() -> PublicSettings:
        return cfg_store.get_public_settings()

    @api.put("/settings", response_model=PublicSettings, tags=["settings"])
    def put_settings(payload: SettingsUpdate) -> PublicSettings:
        return cfg_store.update_settings(payload)

    @api.get("/songs", response_model=list[SongSummary], tags=["songs"])
    def list_songs(
        category: SongCategory | None = None,
        project_id: str | None = None,
    ) -> list[SongSummary]:
        return song_store.list_songs(category=category, project_id=project_id)

    def _run_analysis_worker(
        song_id: str,
        filename: str,
        audio_path: Path,
        chord_backend: ChordBackend,
        override_key: str | None,
        profile: AnalysisProfile,
        category: SongCategory,
        project_id: str | None,
    ) -> None:
        try:
            def _on_progress(msg: str) -> None:
                stage, pct = _infer_progress_stage(msg)
                song_store.set_status(
                    JobStatus(
                        song_id=song_id,
                        filename=filename,
                        status="running",
                        progress=msg,
                        progress_pct=pct,
                        stage=stage,
                        category=category,
                        project_id=project_id,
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
                        progress_pct=100,
                        stage="done",
                        category=category,
                        project_id=project_id,
                    )
                )
        except Exception as exc:
            song_store.set_status(
                JobStatus(
                    song_id=song_id,
                    filename=filename,
                    status="error",
                    progress="Error durante el análisis.",
                    progress_pct=0,
                    stage="error",
                    error=str(exc),
                    category=category,
                    project_id=project_id,
                )
            )

    @api.post("/songs", status_code=202, response_model=JobStatus, tags=["songs"])
    async def upload_song(
        file: UploadFile = File(...),
        chord_backend: ChordBackend = Form("cqt"),
        override_key: str | None = Form(None),
        profile: AnalysisProfile | None = Form(None),
        category: SongCategory = Form("reference"),
        project_id: str | None = Form(None),
    ) -> JobStatus:
        filename = file.filename or "audio.wav"
        content = await file.read()
        if len(content) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="El archivo supera el límite de 100 MB.")

        try:
            song_id, audio_path = song_store.save_upload(filename, content)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        clean_project_id = project_id.strip() if project_id and project_id.strip() else None

        existing = song_store.get_analysis(song_id)
        if existing is not None and not override_key:
            ready = JobStatus(
                song_id=song_id,
                filename=existing.filename,
                status="ready",
                progress="Cargado desde caché local.",
                progress_pct=100,
                stage="done",
                category=category,
                project_id=clean_project_id,
            )
            song_store.set_status(ready)
            return ready

        queued = JobStatus(
            song_id=song_id,
            filename=filename,
            status="queued",
            progress="En cola para análisis...",
            progress_pct=5,
            stage="queued",
            category=category,
            project_id=clean_project_id,
        )
        song_store.set_status(queued)

        clean_key = override_key.strip() if override_key and override_key.strip() else None
        effective_profile = profile or cfg_store.get_analysis_profile()
        worker = threading.Thread(
            target=_run_analysis_worker,
            args=(
                song_id,
                filename,
                audio_path,
                chord_backend,
                clean_key,
                effective_profile,
                category,
                clean_project_id,
            ),
            daemon=True,
        )
        worker.start()
        return queued

    @api.patch("/songs/{song_id}/meta", response_model=SongSummary, tags=["songs"])
    def patch_song_meta(song_id: str, payload: UpdateSongMetaRequest) -> SongSummary:
        update_project = "project_id" in payload.model_fields_set
        clean_proj = (
            payload.project_id.strip()
            if isinstance(payload.project_id, str) and payload.project_id.strip()
            else None
        )
        try:
            return song_store.update_song_meta(
                song_id,
                category=payload.category,
                project_id=clean_proj,
                update_project=update_project,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @api.get("/projects", response_model=list[CompositionProject], tags=["projects"])
    def list_projects() -> list[CompositionProject]:
        return song_store.list_projects()

    @api.post("/projects", status_code=201, response_model=CompositionProject, tags=["projects"])
    def create_project(payload: CreateProjectRequest) -> CompositionProject:
        try:
            return song_store.create_project(
                name=payload.name,
                description=payload.description,
                goal=payload.goal,
                target_key=payload.target_key,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.patch("/projects/{project_id}", response_model=CompositionProject, tags=["projects"])
    def update_project(project_id: str, payload: UpdateProjectRequest) -> CompositionProject:
        try:
            return song_store.update_project(
                project_id,
                name=payload.name,
                description=payload.description,
                goal=payload.goal,
                target_key=payload.target_key,
                update_target_key="target_key" in payload.model_fields_set,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @api.delete("/projects/{project_id}", status_code=204, tags=["projects"])
    def delete_project(project_id: str) -> Response:
        deleted = song_store.delete_project(project_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="Proyecto no encontrado.")
        return Response(status_code=204)

    @api.get("/songs/{song_id}/status", response_model=JobStatus, tags=["songs"])
    def get_song_status(song_id: str) -> JobStatus:
        try:
            status = song_store.get_status(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if status is None:
            raise HTTPException(status_code=404, detail="Canción no encontrada.")
        return status

    def _find_stems_dir(song_id: str) -> Path | None:
        safe_id = "".join(ch for ch in song_id if ch.isalnum() or ch in ("-", "_"))
        if not safe_id or safe_id != song_id:
            raise ValueError(f"ID de canción inválido: {song_id!r}")

        candidates: list[Path] = []
        analysis = song_store.get_analysis(song_id)
        if analysis is not None:
            demucs_model = analysis.metadata.get("demucs_model")
            if isinstance(demucs_model, str) and demucs_model and demucs_model != "htdemucs":
                candidates.append(cache_root / safe_id / f"stems_{demucs_model}")

        candidates.append(cache_root / safe_id / "stems")
        song_cache_dir = cache_root / safe_id
        if song_cache_dir.exists():
            for child in sorted(song_cache_dir.iterdir()):
                if child.is_dir() and child.name.startswith("stems") and child not in candidates:
                    candidates.append(child)

        audio_path = song_store.get_audio_path(song_id)
        if audio_path is not None:
            candidates.append(audio_path.parent / "stems")

        for directory in candidates:
            if directory.exists() and any((directory / f"{s}.wav").exists() for s in VALID_MIXER_STEMS):
                return directory
        return None

    @api.get("/songs/{song_id}", response_model=SongAnalysis, tags=["analysis"])
    def get_song_analysis(song_id: str) -> SongAnalysis:
        try:
            analysis = song_store.get_analysis(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if analysis is None:
            raise HTTPException(status_code=404, detail="Análisis no disponible todavía.")
        return enrich_analysis_roman_numerals(analysis)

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

    @api.get("/songs/{song_id}/stems", response_model=StemsResponse, tags=["songs"])
    def list_song_stems(song_id: str) -> StemsResponse:
        try:
            stems_dir = _find_stems_dir(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if stems_dir is None:
            return StemsResponse(available=False, stems=[])
        available = [s for s in VALID_MIXER_STEMS if (stems_dir / f"{s}.wav").exists()]
        return StemsResponse(available=bool(available), stems=available)

    @api.get("/songs/{song_id}/stems/{stem_name}", tags=["songs"])
    def get_song_stem_audio(song_id: str, stem_name: str) -> FileResponse:
        clean_stem = stem_name.strip().lower()
        if clean_stem not in VALID_ALL_STEMS:
            raise HTTPException(
                status_code=400,
                detail=f"Stem inválido: {stem_name!r}. Usa: {', '.join(sorted(VALID_ALL_STEMS))}",
            )
        try:
            stems_dir = _find_stems_dir(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if stems_dir is None:
            raise HTTPException(status_code=404, detail="Stems no disponibles para esta canción.")
        stem_path = stems_dir / f"{clean_stem}.wav"
        if not stem_path.exists():
            raise HTTPException(status_code=404, detail=f"Stem '{clean_stem}' no encontrado.")
        return FileResponse(str(stem_path), media_type="audio/wav")

    @api.get("/songs/{song_id}/export", tags=["analysis"])
    def export_song_analysis(song_id: str, format: ExportFormat = "midi") -> Response:
        try:
            analysis = song_store.get_analysis(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if analysis is None:
            raise HTTPException(status_code=404, detail="Análisis no disponible todavía.")
        enriched = enrich_analysis_roman_numerals(analysis)
        content, media_type, ext = export_song(enriched, format)
        safe_stem = "".join(
            ch if ch.isalnum() or ch in ("-", "_", " ") else "_"
            for ch in Path(enriched.filename).stem
        ).strip() or song_id
        return Response(
            content=content,
            media_type=media_type,
            headers={
                "Content-Disposition": f'attachment; filename="{safe_stem}.{ext}"',
            },
        )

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

    def _resolve_active_tutor() -> GeminiMusicTutor | MultiProviderMusicTutor:
        if injected_tutor is not None:
            return injected_tutor
        provider, model, base_url, api_key = cfg_store.get_active_llm()
        return MultiProviderMusicTutor(
            provider=provider,
            model=model,
            api_key=api_key,
            base_url=base_url,
        )

    def _sse_stream(
        chunks: Iterator[str],
        *,
        model: str,
        provider: str,
        on_complete: Callable[[str], None] | None = None,
    ) -> Iterator[str]:
        collected: list[str] = []
        try:
            for text in chunks:
                if text:
                    collected.append(text)
                    yield f"data: {json.dumps({'type': 'delta', 'text': text}, ensure_ascii=False)}\n\n"
            full_text = "".join(collected).strip()
            if on_complete is not None and full_text:
                try:
                    on_complete(full_text)
                except Exception:
                    pass
            yield f"data: {json.dumps({'type': 'done', 'model': model, 'provider': provider}, ensure_ascii=False)}\n\n"
        except (ValueError, TutorAPIError, RuntimeError) as exc:
            yield f"data: {json.dumps({'type': 'error', 'detail': str(exc)}, ensure_ascii=False)}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'detail': str(exc)}, ensure_ascii=False)}\n\n"

    def _general_chat_scope(project_id: str | None) -> str:
        clean = project_id.strip() if project_id and project_id.strip() else None
        return f"project:{clean}" if clean else "general"

    @api.get("/chat/history", response_model=ChatHistoryResponse, tags=["tutor"])
    def get_general_chat_history(project_id: str | None = None) -> ChatHistoryResponse:
        scope_id = _general_chat_scope(project_id)
        msgs = [ChatMessage(**m) for m in song_store.get_chat_history(scope_id)]
        return ChatHistoryResponse(scope_id=scope_id, messages=msgs)

    @api.delete("/chat/history", status_code=204, tags=["tutor"])
    def delete_general_chat_history(project_id: str | None = None) -> Response:
        song_store.clear_chat_history(_general_chat_scope(project_id))
        return Response(status_code=204)

    @api.get("/songs/{song_id}/chat/history", response_model=ChatHistoryResponse, tags=["tutor"])
    def get_song_chat_history(song_id: str) -> ChatHistoryResponse:
        scope_id = f"song:{song_id}"
        msgs = [ChatMessage(**m) for m in song_store.get_chat_history(scope_id)]
        return ChatHistoryResponse(scope_id=scope_id, messages=msgs)

    @api.delete("/songs/{song_id}/chat/history", status_code=204, tags=["tutor"])
    def delete_song_chat_history(song_id: str) -> Response:
        song_store.clear_chat_history(f"song:{song_id}")
        return Response(status_code=204)

    @api.post("/chat", response_model=TutorResponse, tags=["tutor"])
    def chat_general(payload: GeneralChatRequest) -> TutorResponse:
        active_tutor = _resolve_active_tutor()
        composition_context = song_store.build_composition_context(
            project_id=payload.project_id,
            include_own_songs=payload.include_own_songs,
            reference_song_ids=payload.reference_song_ids,
        )
        try:
            response = active_tutor.ask_general(
                payload.question,
                history=payload.history,
                composition_context=composition_context,
            )
            song_store.append_chat_turn(
                _general_chat_scope(payload.project_id),
                payload.question,
                response.answer,
            )
            return response
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except TutorAPIError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    @api.post("/chat/stream", tags=["tutor"])
    def chat_general_stream(payload: GeneralChatRequest) -> StreamingResponse:
        active_tutor = _resolve_active_tutor()
        provider = getattr(active_tutor, "provider", "gemini")
        scope_id = _general_chat_scope(payload.project_id)
        composition_context = song_store.build_composition_context(
            project_id=payload.project_id,
            include_own_songs=payload.include_own_songs,
            reference_song_ids=payload.reference_song_ids,
        )
        chunks = active_tutor.stream_ask_general(
            payload.question,
            history=payload.history,
            composition_context=composition_context,
        )
        return StreamingResponse(
            _sse_stream(
                chunks,
                model=active_tutor.model,
                provider=provider,
                on_complete=lambda answer: song_store.append_chat_turn(
                    scope_id, payload.question, answer
                ),
            ),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @api.post("/songs/{song_id}/chat", response_model=TutorResponse, tags=["tutor"])
    def chat_with_tutor(song_id: str, payload: ChatRequest) -> TutorResponse:
        try:
            analysis = song_store.get_analysis(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if analysis is None:
            raise HTTPException(status_code=404, detail="Análisis no encontrado.")

        active_tutor = _resolve_active_tutor()
        try:
            response = active_tutor.ask(
                analysis,
                payload.question,
                start_bar=payload.start_bar,
                end_bar=payload.end_bar,
                history=payload.history,
                override_key=payload.override_key,
            )
            song_store.append_chat_turn(
                f"song:{song_id}", payload.question, response.answer
            )
            return response
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except TutorAPIError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    @api.post("/songs/{song_id}/chat/stream", tags=["tutor"])
    def chat_with_tutor_stream(song_id: str, payload: ChatRequest) -> StreamingResponse:
        try:
            analysis = song_store.get_analysis(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if analysis is None:
            raise HTTPException(status_code=404, detail="Análisis no encontrado.")

        active_tutor = _resolve_active_tutor()
        provider = getattr(active_tutor, "provider", "gemini")
        chunks = active_tutor.stream_ask(
            analysis,
            payload.question,
            start_bar=payload.start_bar,
            end_bar=payload.end_bar,
            history=payload.history,
            override_key=payload.override_key,
        )
        return StreamingResponse(
            _sse_stream(
                chunks,
                model=active_tutor.model,
                provider=provider,
                on_complete=lambda answer: song_store.append_chat_turn(
                    f"song:{song_id}", payload.question, answer
                ),
            ),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    app.include_router(api)
    return app


app = create_app()

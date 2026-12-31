"""FastAPI local backend serving the analysis API, audio streaming, and web UI."""

from __future__ import annotations

import os
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from music_tutor.cache import DEFAULT_CACHE_DIR
from music_tutor.models import SongAnalysis
from music_tutor.pipeline.chords import ChordBackend
from music_tutor.pipeline.runner import analyze_song
from music_tutor.storage import JobStatus, SongStore
from music_tutor.tutor import ChatMessage, GeminiMusicTutor, TutorAPIError, TutorResponse

STATIC_DIR = Path(__file__).parent / "static"
MAX_UPLOAD_BYTES = 100 * 1024 * 1024  # 100 MB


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


def create_app(
    *,
    store: SongStore | None = None,
    tutor: GeminiMusicTutor | None = None,
    analyzer: Callable[..., SongAnalysis] | None = None,
    cache_root: Path = DEFAULT_CACHE_DIR,
) -> FastAPI:
    """Create and configure the FastAPI application."""
    app = FastAPI(title="Music AI Tutor", version="0.1.0")
    song_store = store or SongStore(root_dir=cache_root / "web_songs")
    music_tutor = tutor or GeminiMusicTutor()
    run_analyzer = analyzer or analyze_song

    if STATIC_DIR.exists():
        app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

    @app.get("/", include_in_schema=False)
    def index() -> FileResponse:
        index_file = STATIC_DIR / "index.html"
        if not index_file.exists():
            raise HTTPException(status_code=404, detail="Frontend no encontrado.")
        return FileResponse(str(index_file))

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "model": music_tutor.model,
            "gemini_configured": bool(music_tutor.api_key or os.environ.get("GEMINI_API_KEY")),
        }

    @app.get("/api/songs")
    def list_songs() -> list[dict[str, Any]]:
        return song_store.list_songs()

    def _run_analysis_worker(
        song_id: str,
        filename: str,
        audio_path: Path,
        chord_backend: ChordBackend,
        override_key: str | None,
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

            _on_progress("Iniciando análisis...")
            analysis = run_analyzer(
                audio_path=audio_path,
                chord_backend=chord_backend,
                cache_root=cache_root,
                use_cache=True,
                override_key=override_key,
                on_progress=_on_progress,
            )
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

    @app.post("/api/songs", status_code=202)
    async def upload_song(
        file: UploadFile = File(...),
        chord_backend: ChordBackend = Form("cqt"),
        override_key: str | None = Form(None),
    ) -> dict[str, Any]:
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
            return ready.model_dump(mode="json")

        queued = JobStatus(
            song_id=song_id,
            filename=filename,
            status="queued",
            progress="En cola para análisis...",
        )
        song_store.set_status(queued)

        clean_key = override_key.strip() if override_key and override_key.strip() else None
        worker = threading.Thread(
            target=_run_analysis_worker,
            args=(song_id, filename, audio_path, chord_backend, clean_key),
            daemon=True,
        )
        worker.start()
        return queued.model_dump(mode="json")

    @app.get("/api/songs/{song_id}/status")
    def get_song_status(song_id: str) -> dict[str, Any]:
        try:
            status = song_store.get_status(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if status is None:
            raise HTTPException(status_code=404, detail="Canción no encontrada.")
        return status.model_dump(mode="json")

    @app.get("/api/songs/{song_id}")
    def get_song_analysis(song_id: str) -> dict[str, Any]:
        try:
            analysis = song_store.get_analysis(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if analysis is None:
            raise HTTPException(status_code=404, detail="Análisis no disponible todavía.")
        return analysis.model_dump(mode="json")

    @app.get("/api/songs/{song_id}/audio")
    def get_song_audio(song_id: str) -> FileResponse:
        try:
            audio_path = song_store.get_audio_path(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if audio_path is None:
            raise HTTPException(status_code=404, detail="Archivo de audio no encontrado.")
        return FileResponse(str(audio_path))

    @app.patch("/api/songs/{song_id}/bars/{bar_number}")
    def patch_bar_chord(
        song_id: str,
        bar_number: int,
        payload: UpdateBarChordRequest,
    ) -> dict[str, Any]:
        try:
            updated = song_store.update_bar_chord(song_id, bar_number, payload.user_chord)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return updated.model_dump(mode="json")

    @app.patch("/api/songs/{song_id}/key")
    def patch_song_key(song_id: str, payload: UpdateKeyRequest) -> dict[str, Any]:
        try:
            updated = song_store.update_song_key(song_id, payload.key)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return updated.model_dump(mode="json")

    @app.post("/api/songs/{song_id}/chat", response_model=TutorResponse)
    def chat_with_tutor(song_id: str, payload: ChatRequest) -> TutorResponse:
        try:
            analysis = song_store.get_analysis(song_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if analysis is None:
            raise HTTPException(status_code=404, detail="Análisis no encontrado.")

        try:
            return music_tutor.ask(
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

    return app


app = create_app()

"""MongoDB-backed NoSQL store for songs, harmonic JSON analyses, and composition projects."""

from __future__ import annotations

import hashlib
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from music_tutor.cache import DEFAULT_CACHE_DIR
from music_tutor.models import BarAnalysis, SongAnalysis
from music_tutor.pipeline.key import parse_key_string
from music_tutor.storage import (
    ALLOWED_AUDIO_EXTENSIONS,
    CompositionProject,
    JobStatus,
    SongCategory,
    SongSummary,
    _respell_bar_for_key,
    summarize_analysis_for_composition,
)
from music_tutor.theory import chord_to_roman_numeral, pitch_class_table_for_key


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class MongoSongStore:
    """Persists song metadata, SongAnalysis JSON documents, and projects in MongoDB.

    Audio binaries remain on a mounted volume under ``audio_root`` so HTTP Range
    streaming stays fast and avoids MongoDB's 16 MB BSON document limit.
    """

    backend_name: Literal["local", "mongodb"] = "mongodb"

    def __init__(
        self,
        mongo_uri: str,
        *,
        db_name: str = "music_ai_tutor",
        audio_root: Path | None = None,
        client: Any | None = None,
    ) -> None:
        if client is None:
            from pymongo import MongoClient

            client = MongoClient(mongo_uri, serverSelectionTimeoutMS=5000)

        self._client = client
        self._db = self._client[db_name]
        self._songs = self._db["songs"]
        self._projects = self._db["projects"]
        self._chats = self._db["chats"]

        self.audio_root = (audio_root or (DEFAULT_CACHE_DIR / "web_songs")).resolve()
        self.audio_root.mkdir(parents=True, exist_ok=True)

        # Ensure query indexes for category/project/recency lookups
        try:
            self._songs.create_index("category")
            self._songs.create_index("project_id")
            self._songs.create_index("updated_at")
            self._projects.create_index("updated_at")
        except Exception:
            pass

    def _song_dir(self, song_id: str) -> Path:
        safe_id = "".join(ch for ch in song_id if ch.isalnum() or ch in ("-", "_"))
        if not safe_id or safe_id != song_id:
            raise ValueError(f"ID de canción inválido: {song_id!r}")
        return self.audio_root / safe_id

    def save_upload(self, filename: str, content: bytes) -> tuple[str, Path]:
        if not content:
            raise ValueError("El archivo de audio está vacío.")
        suffix = Path(filename).suffix.lower() or ".wav"
        if suffix not in ALLOWED_AUDIO_EXTENSIONS:
            raise ValueError(
                f"Formato no soportado ({suffix}). Usa: {', '.join(sorted(ALLOWED_AUDIO_EXTENSIONS))}"
            )
        song_id = hashlib.sha256(content).hexdigest()[:16]
        sdir = self._song_dir(song_id)
        sdir.mkdir(parents=True, exist_ok=True)
        audio_path = sdir / f"audio{suffix}"
        if not audio_path.exists():
            audio_path.write_bytes(content)
        return song_id, audio_path

    def get_audio_path(self, song_id: str) -> Path | None:
        sdir = self._song_dir(song_id)
        if not sdir.exists():
            return None
        for ext in sorted(ALLOWED_AUDIO_EXTENSIONS):
            candidate = sdir / f"audio{ext}"
            if candidate.exists():
                return candidate
        return None

    def set_status(self, status: JobStatus) -> None:
        self._song_dir(status.song_id)  # validate safe song_id
        self._songs.update_one(
            {"_id": status.song_id},
            {
                "$set": {
                    "song_id": status.song_id,
                    "filename": status.filename,
                    "status": status.status,
                    "progress": status.progress,
                    "progress_pct": status.progress_pct,
                    "stage": status.stage,
                    "error": status.error,
                    "category": status.category,
                    "project_id": status.project_id,
                    "updated_at": _now_iso(),
                }
            },
            upsert=True,
        )

    def get_status(self, song_id: str) -> JobStatus | None:
        self._song_dir(song_id)
        doc = self._songs.find_one({"_id": song_id}, {"analysis": 0})
        if not doc:
            return None
        return JobStatus(
            song_id=doc["song_id"],
            filename=doc["filename"],
            status=doc["status"],
            progress=doc.get("progress", ""),
            progress_pct=int(doc.get("progress_pct", 0) or 0),
            stage=doc.get("stage"),
            error=doc.get("error"),
            category=doc.get("category", "reference"),
            project_id=doc.get("project_id"),
        )

    def save_analysis(self, analysis: SongAnalysis) -> None:
        self._song_dir(analysis.song_id)
        self._songs.update_one(
            {"_id": analysis.song_id},
            {
                "$set": {
                    "song_id": analysis.song_id,
                    "filename": analysis.filename,
                    "bpm": analysis.bpm,
                    "key": analysis.key.key,
                    "bars_count": len(analysis.bars),
                    "duration": analysis.duration,
                    "analysis": analysis.model_dump(mode="json"),
                    "updated_at": _now_iso(),
                },
                "$setOnInsert": {
                    "status": "ready",
                    "progress": "Análisis completado.",
                    "error": None,
                    "category": "reference",
                    "project_id": None,
                },
            },
            upsert=True,
        )

    def get_analysis(self, song_id: str) -> SongAnalysis | None:
        self._song_dir(song_id)
        doc = self._songs.find_one({"_id": song_id}, {"analysis": 1})
        if not doc or not doc.get("analysis"):
            return None
        return SongAnalysis.model_validate(doc["analysis"])

    def update_song_meta(
        self,
        song_id: str,
        *,
        category: SongCategory | None = None,
        project_id: str | None = None,
        update_project: bool = False,
    ) -> SongSummary:
        self._song_dir(song_id)
        updates: dict[str, Any] = {"updated_at": _now_iso()}
        if category is not None:
            updates["category"] = category
        if update_project:
            updates["project_id"] = project_id
        res = self._songs.update_one({"_id": song_id}, {"$set": updates})
        if res.matched_count == 0:
            raise KeyError(f"Canción no encontrada: {song_id}")
        doc = self._songs.find_one({"_id": song_id}, {"analysis": 0})
        if not doc:
            raise KeyError(f"Canción no encontrada: {song_id}")
        return self._doc_to_summary(doc)

    @staticmethod
    def _doc_to_summary(doc: dict[str, Any]) -> SongSummary:
        return SongSummary(
            song_id=doc["song_id"],
            filename=doc["filename"],
            status=doc["status"],
            progress=doc.get("progress", ""),
            progress_pct=int(doc.get("progress_pct", 0) or 0),
            stage=doc.get("stage"),
            error=doc.get("error"),
            category=doc.get("category", "reference"),
            project_id=doc.get("project_id"),
            bpm=doc.get("bpm"),
            key=doc.get("key"),
            bars_count=doc.get("bars_count"),
            duration=doc.get("duration"),
        )

    def list_songs(
        self,
        *,
        category: SongCategory | None = None,
        project_id: str | None = None,
    ) -> list[SongSummary]:
        query: dict[str, Any] = {}
        if category is not None:
            query["category"] = category
        if project_id is not None:
            query["project_id"] = project_id
        cursor = self._songs.find(query, {"analysis": 0}).sort("updated_at", -1)
        return [self._doc_to_summary(doc) for doc in cursor]

    def delete_song(self, song_id: str) -> bool:
        sdir = self._song_dir(song_id)
        res = self._songs.delete_one({"_id": song_id})
        if sdir.exists():
            shutil.rmtree(sdir)
        self.clear_chat_history(f"song:{song_id}")
        return res.deleted_count > 0

    def update_bar_chord(self, song_id: str, bar_number: int, user_chord: str | None) -> SongAnalysis:
        analysis = self.get_analysis(song_id)
        if analysis is None:
            raise KeyError(f"Análisis no encontrado para {song_id}")

        clean_chord = user_chord.strip() if isinstance(user_chord, str) and user_chord.strip() else None
        tonic, mode = analysis.key.tonic, analysis.key.mode
        found = False
        new_bars: list[BarAnalysis] = []
        for bar in analysis.bars:
            if bar.bar == bar_number:
                found = True
                effective = clean_chord or bar.selected_chord
                new_bars.append(
                    bar.model_copy(
                        update={
                            "user_chord": clean_chord,
                            "roman_numeral": chord_to_roman_numeral(effective, tonic, mode),
                        }
                    )
                )
            else:
                new_bars.append(bar)
        if not found:
            raise KeyError(f"Compás {bar_number} no encontrado en {song_id}")

        updated = analysis.model_copy(update={"bars": new_bars})
        self.save_analysis(updated)
        return updated

    def update_song_key(self, song_id: str, key_str: str) -> SongAnalysis:
        analysis = self.get_analysis(song_id)
        if analysis is None:
            raise KeyError(f"Análisis no encontrado para {song_id}")

        new_key = parse_key_string(key_str)
        table = pitch_class_table_for_key(new_key.tonic, new_key.mode)
        respelled_bars = [
            _respell_bar_for_key(bar, table, tonic=new_key.tonic, mode=new_key.mode)
            for bar in analysis.bars
        ]
        new_meta = {
            **analysis.metadata,
            "enharmonic_preference": "sharps" if "D#" in table else "flats",
        }
        updated = analysis.model_copy(
            update={"key": new_key, "bars": respelled_bars, "metadata": new_meta}
        )
        self.save_analysis(updated)
        return updated

    # ------------------------------------------------------------------
    # Composition Projects CRUD
    # ------------------------------------------------------------------

    @staticmethod
    def _doc_to_project(doc: dict[str, Any]) -> CompositionProject:
        return CompositionProject(
            project_id=doc["project_id"],
            name=doc["name"],
            description=doc.get("description", ""),
            goal=doc.get("goal", ""),
            target_key=doc.get("target_key"),
            created_at=doc.get("created_at", _now_iso()),
            updated_at=doc.get("updated_at", _now_iso()),
        )

    def list_projects(self) -> list[CompositionProject]:
        cursor = self._projects.find({}).sort("updated_at", -1)
        return [self._doc_to_project(doc) for doc in cursor]

    def get_project(self, project_id: str) -> CompositionProject | None:
        doc = self._projects.find_one({"_id": project_id})
        return self._doc_to_project(doc) if doc else None

    def create_project(
        self,
        *,
        name: str,
        description: str = "",
        goal: str = "",
        target_key: str | None = None,
    ) -> CompositionProject:
        clean_name = name.strip()
        if not clean_name:
            raise ValueError("El nombre del proyecto no puede estar vacío.")
        now = _now_iso()
        project_id = uuid.uuid4().hex[:12]
        project = CompositionProject(
            project_id=project_id,
            name=clean_name,
            description=description.strip(),
            goal=goal.strip(),
            target_key=target_key.strip() if target_key and target_key.strip() else None,
            created_at=now,
            updated_at=now,
        )
        doc = project.model_dump(mode="json")
        doc["_id"] = project_id
        self._projects.insert_one(doc)
        return project

    def update_project(
        self,
        project_id: str,
        *,
        name: str | None = None,
        description: str | None = None,
        goal: str | None = None,
        target_key: str | None = None,
        update_target_key: bool = False,
    ) -> CompositionProject:
        updates: dict[str, Any] = {"updated_at": _now_iso()}
        if name is not None and name.strip():
            updates["name"] = name.strip()
        if description is not None:
            updates["description"] = description.strip()
        if goal is not None:
            updates["goal"] = goal.strip()
        if update_target_key:
            updates["target_key"] = (
                target_key.strip() if target_key and target_key.strip() else None
            )
        res = self._projects.update_one({"_id": project_id}, {"$set": updates})
        if res.matched_count == 0:
            raise KeyError(f"Proyecto no encontrado: {project_id}")
        proj = self.get_project(project_id)
        if proj is None:
            raise KeyError(f"Proyecto no encontrado: {project_id}")
        return proj

    def delete_project(self, project_id: str) -> bool:
        res = self._projects.delete_one({"_id": project_id})
        if res.deleted_count == 0:
            return False
        self._songs.update_many(
            {"project_id": project_id},
            {"$set": {"project_id": None, "updated_at": _now_iso()}},
        )
        return True

    def build_composition_context(
        self,
        *,
        project_id: str | None = None,
        include_own_songs: bool = True,
        reference_song_ids: list[str] | None = None,
        limit: int = 8,
    ) -> dict[str, Any] | None:
        project = self.get_project(project_id) if project_id else None
        own_digests: list[dict[str, Any]] = []
        ref_digests: list[dict[str, Any]] = []

        if include_own_songs:
            q: dict[str, Any] = {"category": "own", "status": "ready"}
            if project_id:
                q["project_id"] = project_id
            for doc in self._songs.find(q).sort("updated_at", -1).limit(limit):
                if doc.get("analysis"):
                    analysis = SongAnalysis.model_validate(doc["analysis"])
                    own_digests.append(
                        summarize_analysis_for_composition(
                            analysis,
                            category="own",
                            project_id=doc.get("project_id"),
                        )
                    )

        explicit_refs = list(reference_song_ids or [])
        if explicit_refs:
            for doc in self._songs.find({"_id": {"$in": explicit_refs[:limit]}, "status": "ready"}):
                if doc.get("analysis"):
                    analysis = SongAnalysis.model_validate(doc["analysis"])
                    ref_digests.append(
                        summarize_analysis_for_composition(
                            analysis,
                            category=doc.get("category", "reference"),
                            project_id=doc.get("project_id"),
                        )
                    )
        elif project_id:
            q_ref: dict[str, Any] = {
                "category": "reference",
                "project_id": project_id,
                "status": "ready",
            }
            for doc in self._songs.find(q_ref).sort("updated_at", -1).limit(limit):
                if doc.get("analysis"):
                    analysis = SongAnalysis.model_validate(doc["analysis"])
                    ref_digests.append(
                        summarize_analysis_for_composition(
                            analysis,
                            category="reference",
                            project_id=doc.get("project_id"),
                        )
                    )

        if not project and not own_digests and not ref_digests:
            return None

        payload: dict[str, Any] = {}
        if project is not None:
            payload["project"] = {
                "project_id": project.project_id,
                "name": project.name,
                "description": project.description,
                "goal": project.goal,
                "target_key": project.target_key,
            }
        if own_digests:
            payload["own_songs"] = own_digests
        if ref_digests:
            payload["reference_songs"] = ref_digests
        return payload

    # ------------------------------------------------------------------
    # Persistent Chat History (per song, project, or general tutor)
    # ------------------------------------------------------------------

    def get_chat_history(self, scope_id: str) -> list[dict[str, str]]:
        doc = self._chats.find_one({"_id": scope_id})
        if not doc or not isinstance(doc.get("messages"), list):
            return []
        return [
            {"role": str(m["role"]), "content": str(m["content"])}
            for m in doc["messages"]
            if isinstance(m, dict)
            and m.get("role") in ("user", "model")
            and isinstance(m.get("content"), str)
        ]

    def append_chat_turn(
        self,
        scope_id: str,
        question: str,
        answer: str,
        *,
        max_messages: int = 100,
    ) -> list[dict[str, str]]:
        history = self.get_chat_history(scope_id)
        history.append({"role": "user", "content": question})
        history.append({"role": "model", "content": answer})
        trimmed = history[-max_messages:]
        self._chats.update_one(
            {"_id": scope_id},
            {"$set": {"messages": trimmed, "updated_at": _now_iso()}},
            upsert=True,
        )
        return trimmed

    def clear_chat_history(self, scope_id: str) -> bool:
        res = self._chats.delete_one({"_id": scope_id})
        return res.deleted_count > 0


"""Local file-backed store for uploaded songs, analysis JSONs, categories, projects, and user edits."""

from __future__ import annotations

import hashlib
import json
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from music_tutor.cache import DEFAULT_CACHE_DIR
from music_tutor.models import BarAnalysis, ChordCandidate, SongAnalysis, SubBarChord
from music_tutor.pipeline.key import parse_key_string
from music_tutor.theory import (
    chord_to_roman_numeral,
    pitch_class_table_for_key,
    respell_chord_symbol,
    respell_pitch_class,
    respell_pitch_name,
)

ALLOWED_AUDIO_EXTENSIONS = {".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac", ".opus"}
SongCategory = Literal["reference", "own"]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class CompositionProject(BaseModel):
    """A songwriting/composition project grouping own tracks and references."""

    model_config = ConfigDict(frozen=True)

    project_id: str
    name: str = Field(..., min_length=1, max_length=120)
    description: str = ""
    goal: str = ""
    target_key: str | None = None
    created_at: str = Field(default_factory=_now_iso)
    updated_at: str = Field(default_factory=_now_iso)


class JobStatus(BaseModel):
    """Status of a song analysis job."""

    model_config = ConfigDict(frozen=True)

    song_id: str
    filename: str
    status: Literal["queued", "running", "ready", "error"]
    progress: str = ""
    progress_pct: int = Field(default=0, ge=0, le=100)
    stage: str | None = None
    error: str | None = None
    category: SongCategory = "reference"
    project_id: str | None = None


class SongSummary(BaseModel):
    """Summary metadata for a stored song returned by list endpoints."""

    model_config = ConfigDict(frozen=True)

    song_id: str
    filename: str
    status: Literal["queued", "running", "ready", "error"]
    progress: str = ""
    progress_pct: int = Field(default=0, ge=0, le=100)
    stage: str | None = None
    error: str | None = None
    category: SongCategory = "reference"
    project_id: str | None = None
    bpm: float | None = None
    key: str | None = None
    bars_count: int | None = None
    duration: float | None = None


def summarize_analysis_for_composition(
    analysis: SongAnalysis,
    *,
    category: SongCategory = "reference",
    project_id: str | None = None,
) -> dict[str, Any]:
    """Build a compact harmonic digest of a song for AI composition advising."""
    sections_summary: list[dict[str, Any]] = []
    for bar in analysis.bars:
        chord = bar.user_chord or bar.selected_chord
        if sections_summary and sections_summary[-1]["section"] == bar.section:
            sections_summary[-1]["chords"].append(chord)
            sections_summary[-1]["end_bar"] = bar.bar
        else:
            sections_summary.append(
                {
                    "section": bar.section,
                    "start_bar": bar.bar,
                    "end_bar": bar.bar,
                    "chords": [chord],
                }
            )

    # Cap chords per section to keep prompts compact while preserving harmonic identity
    compact_sections = [
        {
            "section": item["section"],
            "bars": f"{item['start_bar']}-{item['end_bar']}",
            "progression": " | ".join(item["chords"][:16]),
        }
        for item in sections_summary[:10]
    ]
    return {
        "song_id": analysis.song_id,
        "filename": analysis.filename,
        "category": category,
        "project_id": project_id,
        "key": analysis.key.key,
        "bpm": analysis.bpm,
        "bars_count": len(analysis.bars),
        "sections": compact_sections,
    }


def _apply_roman_numerals_to_bar(bar: BarAnalysis, tonic: str, mode: str) -> BarAnalysis:
    """Populate roman_numeral on a bar and all of its sub-bar chords."""
    new_chords = [
        sc.model_copy(
            update={"roman_numeral": chord_to_roman_numeral(sc.chord, tonic, mode)}
        )
        for sc in bar.chords
    ]
    effective_chord = bar.user_chord or bar.selected_chord
    return bar.model_copy(
        update={
            "chords": new_chords,
            "roman_numeral": chord_to_roman_numeral(effective_chord, tonic, mode),
        }
    )


def enrich_analysis_roman_numerals(analysis: SongAnalysis) -> SongAnalysis:
    """Ensure every bar and sub-bar chord has an up-to-date roman_numeral for the song key."""
    tonic, mode = analysis.key.tonic, analysis.key.mode
    needs_update = any(
        b.roman_numeral is None or any(sc.roman_numeral is None for sc in b.chords)
        for b in analysis.bars
    )
    if not needs_update:
        return analysis
    return analysis.model_copy(
        update={
            "bars": [_apply_roman_numerals_to_bar(b, tonic, mode) for b in analysis.bars]
        }
    )


def _respell_bar_for_key(
    bar: BarAnalysis,
    table: tuple[str, ...],
    *,
    tonic: str | None = None,
    mode: str | None = None,
) -> BarAnalysis:
    """Return a new BarAnalysis with all detected notes and chords respelled for the key."""
    new_bass_events = [
        ev.model_copy(
            update={
                "pitch_class": respell_pitch_class(ev.pitch_class, table),
                "pitch_name": respell_pitch_name(ev.pitch_name, table),
            }
        )
        for ev in bar.bass_events
    ]
    new_other_events = [
        ev.model_copy(
            update={
                "pitch_class": respell_pitch_class(ev.pitch_class, table),
                "pitch_name": respell_pitch_name(ev.pitch_name, table),
            }
        )
        for ev in bar.note_events
    ]
    new_candidates = [
        ChordCandidate(
            chord=respell_chord_symbol(c.chord, table),
            root=respell_pitch_class(c.root, table),
            quality=c.quality,
            score=c.score,
        )
        for c in bar.chord_candidates
    ]
    new_chords = [
        SubBarChord(
            start=sc.start,
            end=sc.end,
            chord=respell_chord_symbol(sc.chord, table),
            chord_candidates=[
                ChordCandidate(
                    chord=respell_chord_symbol(c.chord, table),
                    root=respell_pitch_class(c.root, table),
                    quality=c.quality,
                    score=c.score,
                )
                for c in sc.chord_candidates
            ],
            bass_notes=[respell_pitch_class(n, table) for n in sc.bass_notes],
            detected_notes=[respell_pitch_class(n, table) for n in sc.detected_notes],
            confidence=sc.confidence,
            uncertain=sc.uncertain,
            roman_numeral=(
                chord_to_roman_numeral(respell_chord_symbol(sc.chord, table), tonic, mode)
                if tonic and mode
                else sc.roman_numeral
            ),
        )
        for sc in bar.chords
    ]
    selected_parts = [respell_chord_symbol(p.strip(), table) for p in bar.selected_chord.split("|")]
    new_selected = " | ".join(selected_parts)
    effective_chord = bar.user_chord or new_selected
    return bar.model_copy(
        update={
            "bass_notes": [respell_pitch_class(n, table) for n in bar.bass_notes],
            "bass_events": new_bass_events,
            "detected_notes": [respell_pitch_class(n, table) for n in bar.detected_notes],
            "note_events": new_other_events,
            "chord_candidates": new_candidates,
            "chords": new_chords,
            "selected_chord": new_selected,
            "roman_numeral": (
                chord_to_roman_numeral(effective_chord, tonic, mode)
                if tonic and mode
                else bar.roman_numeral
            ),
        }
    )


class SongStore:
    """Persists uploaded audio, job status, projects, and editable SongAnalysis JSONs locally."""

    backend_name: Literal["local", "mongodb"] = "local"

    def __init__(self, root_dir: Path | None = None) -> None:
        self.root_dir = (root_dir or (DEFAULT_CACHE_DIR / "web_songs")).resolve()
        self.root_dir.mkdir(parents=True, exist_ok=True)
        self._projects_file = self.root_dir / "_projects.json"

    def _song_dir(self, song_id: str) -> Path:
        safe_id = "".join(ch for ch in song_id if ch.isalnum() or ch in ("-", "_"))
        if not safe_id or safe_id != song_id:
            raise ValueError(f"ID de canción inválido: {song_id!r}")
        return self.root_dir / safe_id

    def save_upload(self, filename: str, content: bytes) -> tuple[str, Path]:
        """Store uploaded audio bytes under a content-hashed song_id and return (song_id, path)."""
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
        sdir = self._song_dir(status.song_id)
        sdir.mkdir(parents=True, exist_ok=True)
        (sdir / "status.json").write_text(
            json.dumps(status.model_dump(mode="json"), indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

    def get_status(self, song_id: str) -> JobStatus | None:
        status_file = self._song_dir(song_id) / "status.json"
        if not status_file.exists():
            return None
        return JobStatus.model_validate_json(status_file.read_text(encoding="utf-8"))

    def save_analysis(self, analysis: SongAnalysis) -> None:
        sdir = self._song_dir(analysis.song_id)
        sdir.mkdir(parents=True, exist_ok=True)
        (sdir / "analysis.json").write_text(
            json.dumps(analysis.model_dump(mode="json"), indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

    def get_analysis(self, song_id: str) -> SongAnalysis | None:
        analysis_file = self._song_dir(song_id) / "analysis.json"
        if not analysis_file.exists():
            return None
        return SongAnalysis.model_validate_json(analysis_file.read_text(encoding="utf-8"))

    def update_song_meta(
        self,
        song_id: str,
        *,
        category: SongCategory | None = None,
        project_id: str | None = None,
        update_project: bool = False,
    ) -> SongSummary:
        """Update song category (reference/own) and/or project assignment."""
        status = self.get_status(song_id)
        if status is None:
            raise KeyError(f"Canción no encontrada: {song_id}")
        updates: dict[str, Any] = {}
        if category is not None:
            updates["category"] = category
        if update_project:
            updates["project_id"] = project_id
        new_status = status.model_copy(update=updates)
        self.set_status(new_status)
        analysis = self.get_analysis(song_id)
        return SongSummary(
            song_id=new_status.song_id,
            filename=new_status.filename,
            status=new_status.status,
            progress=new_status.progress,
            progress_pct=new_status.progress_pct,
            stage=new_status.stage,
            error=new_status.error,
            category=new_status.category,
            project_id=new_status.project_id,
            bpm=analysis.bpm if analysis is not None else None,
            key=analysis.key.key if analysis is not None else None,
            bars_count=len(analysis.bars) if analysis is not None else None,
            duration=analysis.duration if analysis is not None else None,
        )

    def list_songs(
        self,
        *,
        category: SongCategory | None = None,
        project_id: str | None = None,
    ) -> list[SongSummary]:
        """List all stored songs sorted by most recently updated, with optional filters."""
        items: list[tuple[float, SongSummary]] = []
        if not self.root_dir.exists():
            return []
        for entry in self.root_dir.iterdir():
            if not entry.is_dir():
                continue
            status_file = entry / "status.json"
            if not status_file.exists():
                continue
            try:
                status = JobStatus.model_validate_json(status_file.read_text(encoding="utf-8"))
            except Exception:
                continue
            if category is not None and status.category != category:
                continue
            if project_id is not None and status.project_id != project_id:
                continue
            analysis = self.get_analysis(status.song_id)
            summary = SongSummary(
                song_id=status.song_id,
                filename=status.filename,
                status=status.status,
                progress=status.progress,
                progress_pct=status.progress_pct,
                stage=status.stage,
                error=status.error,
                category=status.category,
                project_id=status.project_id,
                bpm=analysis.bpm if analysis is not None else None,
                key=analysis.key.key if analysis is not None else None,
                bars_count=len(analysis.bars) if analysis is not None else None,
                duration=analysis.duration if analysis is not None else None,
            )
            items.append((status_file.stat().st_mtime, summary))
        items.sort(key=lambda pair: pair[0], reverse=True)
        return [item for _, item in items]

    def delete_song(self, song_id: str) -> bool:
        """Delete a stored song directory and all its associated files."""
        sdir = self._song_dir(song_id)
        if not sdir.exists():
            return False
        shutil.rmtree(sdir)
        self.clear_chat_history(f"song:{song_id}")
        return True

    def update_bar_chord(self, song_id: str, bar_number: int, user_chord: str | None) -> SongAnalysis:
        """Set or clear a manual chord correction on a specific bar (immutably)."""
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
        """Override the song's key manually and respell all detected notes/chords accordingly."""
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

    def _read_projects(self) -> list[CompositionProject]:
        if not self._projects_file.exists():
            return []
        try:
            raw = json.loads(self._projects_file.read_text(encoding="utf-8"))
            if isinstance(raw, list):
                return [CompositionProject.model_validate(item) for item in raw]
        except Exception:
            return []
        return []

    def _write_projects(self, projects: list[CompositionProject]) -> None:
        self._projects_file.write_text(
            json.dumps(
                [p.model_dump(mode="json") for p in projects],
                indent=2,
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

    def list_projects(self) -> list[CompositionProject]:
        projects = self._read_projects()
        projects.sort(key=lambda p: p.updated_at, reverse=True)
        return projects

    def get_project(self, project_id: str) -> CompositionProject | None:
        for proj in self._read_projects():
            if proj.project_id == project_id:
                return proj
        return None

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
        project = CompositionProject(
            project_id=uuid.uuid4().hex[:12],
            name=clean_name,
            description=description.strip(),
            goal=goal.strip(),
            target_key=target_key.strip() if target_key and target_key.strip() else None,
            created_at=now,
            updated_at=now,
        )
        projects = [project, *self._read_projects()]
        self._write_projects(projects)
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
        projects = self._read_projects()
        updated_proj: CompositionProject | None = None
        new_list: list[CompositionProject] = []
        for proj in projects:
            if proj.project_id == project_id:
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
                updated_proj = proj.model_copy(update=updates)
                new_list.append(updated_proj)
            else:
                new_list.append(proj)
        if updated_proj is None:
            raise KeyError(f"Proyecto no encontrado: {project_id}")
        self._write_projects(new_list)
        return updated_proj

    def delete_project(self, project_id: str) -> bool:
        projects = self._read_projects()
        filtered = [p for p in projects if p.project_id != project_id]
        if len(filtered) == len(projects):
            return False
        self._write_projects(filtered)
        # Unlink any songs assigned to this project
        for summary in self.list_songs(project_id=project_id):
            self.update_song_meta(summary.song_id, project_id=None, update_project=True)
        return True

    def build_composition_context(
        self,
        *,
        project_id: str | None = None,
        include_own_songs: bool = True,
        reference_song_ids: list[str] | None = None,
        limit: int = 8,
    ) -> dict[str, Any] | None:
        """Collect compact harmonic digests from stored own/reference songs for AI advising."""
        project = self.get_project(project_id) if project_id else None
        own_digests: list[dict[str, Any]] = []
        ref_digests: list[dict[str, Any]] = []

        if include_own_songs:
            own_summaries = self.list_songs(category="own", project_id=project_id)
            for summary in own_summaries[:limit]:
                if summary.status != "ready":
                    continue
                analysis = self.get_analysis(summary.song_id)
                if analysis is not None:
                    own_digests.append(
                        summarize_analysis_for_composition(
                            analysis,
                            category="own",
                            project_id=summary.project_id,
                        )
                    )

        explicit_refs = list(reference_song_ids or [])
        if explicit_refs:
            for sid in explicit_refs[:limit]:
                status = self.get_status(sid)
                analysis = self.get_analysis(sid)
                if status is not None and analysis is not None:
                    ref_digests.append(
                        summarize_analysis_for_composition(
                            analysis,
                            category=status.category,
                            project_id=status.project_id,
                        )
                    )
        elif project_id:
            ref_summaries = self.list_songs(category="reference", project_id=project_id)
            for summary in ref_summaries[:limit]:
                if summary.status != "ready":
                    continue
                analysis = self.get_analysis(summary.song_id)
                if analysis is not None:
                    ref_digests.append(
                        summarize_analysis_for_composition(
                            analysis,
                            category="reference",
                            project_id=summary.project_id,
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

    def _chat_file(self, scope_id: str) -> Path:
        safe = "".join(ch if ch.isalnum() or ch in ("-", "_", ":") else "_" for ch in scope_id)
        safe = safe.replace(":", "__").strip("_") or "general"
        chats_dir = self.root_dir / "_chats"
        chats_dir.mkdir(parents=True, exist_ok=True)
        return chats_dir / f"{safe}.json"

    def get_chat_history(self, scope_id: str) -> list[dict[str, str]]:
        path = self._chat_file(scope_id)
        if not path.exists():
            return []
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(raw, list):
                return [
                    {"role": str(m["role"]), "content": str(m["content"])}
                    for m in raw
                    if isinstance(m, dict)
                    and m.get("role") in ("user", "model")
                    and isinstance(m.get("content"), str)
                ]
        except Exception:
            return []
        return []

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
        self._chat_file(scope_id).write_text(
            json.dumps(trimmed, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
        return trimmed

    def clear_chat_history(self, scope_id: str) -> bool:
        path = self._chat_file(scope_id)
        if not path.exists():
            return False
        path.unlink()
        return True


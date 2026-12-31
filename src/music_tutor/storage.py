"""Local file-backed store for uploaded songs, analysis JSONs, and user edits."""

from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict

from music_tutor.cache import DEFAULT_CACHE_DIR
from music_tutor.models import BarAnalysis, ChordCandidate, SongAnalysis, SubBarChord
from music_tutor.pipeline.key import parse_key_string
from music_tutor.theory import (
    pitch_class_table_for_key,
    respell_chord_symbol,
    respell_pitch_class,
    respell_pitch_name,
)

ALLOWED_AUDIO_EXTENSIONS = {".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac", ".opus"}


class JobStatus(BaseModel):
    """Status of a song analysis job."""

    model_config = ConfigDict(frozen=True)

    song_id: str
    filename: str
    status: Literal["queued", "running", "ready", "error"]
    progress: str = ""
    error: str | None = None


class SongSummary(BaseModel):
    """Summary metadata for a stored song returned by list endpoints."""

    model_config = ConfigDict(frozen=True)

    song_id: str
    filename: str
    status: Literal["queued", "running", "ready", "error"]
    progress: str = ""
    error: str | None = None
    bpm: float | None = None
    key: str | None = None
    bars_count: int | None = None
    duration: float | None = None


def _respell_bar_for_key(bar: BarAnalysis, table: tuple[str, ...]) -> BarAnalysis:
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
        )
        for sc in bar.chords
    ]
    selected_parts = [respell_chord_symbol(p.strip(), table) for p in bar.selected_chord.split("|")]
    return bar.model_copy(
        update={
            "bass_notes": [respell_pitch_class(n, table) for n in bar.bass_notes],
            "bass_events": new_bass_events,
            "detected_notes": [respell_pitch_class(n, table) for n in bar.detected_notes],
            "note_events": new_other_events,
            "chord_candidates": new_candidates,
            "chords": new_chords,
            "selected_chord": " | ".join(selected_parts),
        }
    )


class SongStore:
    """Persists uploaded audio, job status, and editable SongAnalysis JSONs locally."""

    def __init__(self, root_dir: Path | None = None) -> None:
        self.root_dir = (root_dir or (DEFAULT_CACHE_DIR / "web_songs")).resolve()
        self.root_dir.mkdir(parents=True, exist_ok=True)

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

    def list_songs(self) -> list[SongSummary]:
        """List all stored songs sorted by most recently updated."""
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
            analysis = self.get_analysis(status.song_id)
            summary = SongSummary(
                song_id=status.song_id,
                filename=status.filename,
                status=status.status,
                progress=status.progress,
                error=status.error,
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
        return True

    def update_bar_chord(self, song_id: str, bar_number: int, user_chord: str | None) -> SongAnalysis:
        """Set or clear a manual chord correction on a specific bar (immutably)."""
        analysis = self.get_analysis(song_id)
        if analysis is None:
            raise KeyError(f"Análisis no encontrado para {song_id}")

        clean_chord = user_chord.strip() if isinstance(user_chord, str) and user_chord.strip() else None
        found = False
        new_bars: list[BarAnalysis] = []
        for bar in analysis.bars:
            if bar.bar == bar_number:
                found = True
                new_bars.append(bar.model_copy(update={"user_chord": clean_chord}))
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
        respelled_bars = [_respell_bar_for_key(bar, table) for bar in analysis.bars]
        new_meta = {
            **analysis.metadata,
            "enharmonic_preference": "sharps" if "D#" in table else "flats",
        }
        updated = analysis.model_copy(
            update={"key": new_key, "bars": respelled_bars, "metadata": new_meta}
        )
        self.save_analysis(updated)
        return updated

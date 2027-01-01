"""Data models for bar-level harmonic analysis."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class NoteEvent(BaseModel):
    """A single transcribed note event."""

    model_config = ConfigDict(frozen=True)

    pitch_midi: int = Field(..., ge=0, le=127)
    pitch_name: str
    pitch_class: str
    start: float = Field(..., ge=0.0)
    end: float = Field(..., ge=0.0)
    duration: float = Field(..., ge=0.0)
    amplitude: float = Field(..., ge=0.0, le=1.0)
    source: Literal["bass", "other"]


class ChordCandidate(BaseModel):
    """A candidate chord for a bar with normalized confidence score."""

    model_config = ConfigDict(frozen=True)

    chord: str
    root: str
    quality: str
    score: float = Field(..., ge=0.0, le=1.0)


class SectionSegment(BaseModel):
    """A structural section of a song (intro, verse, chorus, etc.)."""

    model_config = ConfigDict(frozen=True)

    label: str
    start: float = Field(..., ge=0.0)
    end: float = Field(..., ge=0.0)


class KeyCandidate(BaseModel):
    """A candidate musical key with its confidence score."""

    model_config = ConfigDict(frozen=True)

    key: str
    tonic: str
    mode: Literal["major", "minor"]
    confidence: float = Field(..., ge=0.0, le=1.0)


class KeyEstimate(BaseModel):
    """Estimated global musical key of the song."""

    model_config = ConfigDict(frozen=True)

    key: str
    tonic: str
    mode: Literal["major", "minor"]
    confidence: float = Field(..., ge=0.0, le=1.0)
    relative_key: str
    candidates: list[KeyCandidate] = Field(default_factory=list)
    ambiguous_relative: bool = False
    user_override: bool = False


class SubBarChord(BaseModel):
    """A chord event within a bar (after sub-bar detection and merging consecutive duplicates)."""

    model_config = ConfigDict(frozen=True)

    start: float = Field(..., ge=0.0)
    end: float = Field(..., ge=0.0)
    chord: str
    chord_candidates: list[ChordCandidate]
    bass_notes: list[str]
    detected_notes: list[str]
    confidence: float = Field(..., ge=0.0, le=1.0)
    uncertain: bool
    roman_numeral: str | None = None


class BarAnalysis(BaseModel):
    """Fused harmonic information for a single musical bar."""

    model_config = ConfigDict(frozen=True)

    bar: int = Field(..., ge=1)
    start: float = Field(..., ge=0.0)
    end: float = Field(..., ge=0.0)
    beats_in_bar: int = Field(default=4, ge=1)
    local_bpm: float = Field(default=120.0, gt=0.0)
    section: str
    bass_notes: list[str]
    bass_events: list[NoteEvent]
    detected_notes: list[str]
    note_events: list[NoteEvent]
    chords: list[SubBarChord] = Field(default_factory=list)
    chord_candidates: list[ChordCandidate]
    selected_chord: str
    confidence: float = Field(..., ge=0.0, le=1.0)
    uncertain: bool
    user_chord: str | None = None
    roman_numeral: str | None = None


class SongAnalysis(BaseModel):
    """Complete bar-level harmonic analysis of an audio track."""

    model_config = ConfigDict(frozen=True)

    song_id: str
    filename: str
    duration: float = Field(..., ge=0.0)
    bpm: float = Field(..., gt=0.0)
    beats: list[float]
    downbeats: list[float]
    key: KeyEstimate
    sections: list[SectionSegment]
    bars: list[BarAnalysis]
    metadata: dict[str, Any] = Field(default_factory=dict)

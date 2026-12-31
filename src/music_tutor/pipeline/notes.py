"""Step 3b: Polyphonic note transcription using Basic Pitch (ONNX Runtime)."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Literal

from music_tutor.models import NoteEvent

PITCH_CLASSES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]


_CACHED_MODEL: object | None = None
_CACHED_MODEL_PATH: Path | None = None


def _import_basic_pitch():
    """Import basic_pitch suppressing missing optional backend log messages (TF/CoreML/TFLite)."""
    root_logger = logging.getLogger()
    prev_level = root_logger.level
    root_logger.setLevel(logging.ERROR)
    try:
        from basic_pitch import ICASSP_2022_MODEL_PATH
        from basic_pitch.inference import Model, predict
    finally:
        root_logger.setLevel(prev_level)
    return ICASSP_2022_MODEL_PATH, Model, predict


def midi_to_pitch_name(midi: int) -> tuple[str, str]:
    """Convert MIDI integer to (pitch_name e.g. 'C4', pitch_class e.g. 'C')."""
    pc = PITCH_CLASSES[midi % 12]
    octave = (midi // 12) - 1
    return f"{pc}{octave}", pc


def _resolve_onnx_model_path(icassp_model_path: str | Path) -> Path:
    """Resolve Basic Pitch's bundled ONNX model path if present, else default ICASSP path."""
    base_path = Path(icassp_model_path)
    onnx_candidate = base_path.with_suffix(".onnx")
    if onnx_candidate.exists():
        return onnx_candidate
    return base_path


def _get_cached_model(model_cls, model_path: Path):
    """Instantiate and cache Basic Pitch's Model wrapper so ONNX session is reused across stems."""
    global _CACHED_MODEL, _CACHED_MODEL_PATH
    if _CACHED_MODEL is not None and _CACHED_MODEL_PATH == model_path:
        return _CACHED_MODEL
    try:
        _CACHED_MODEL = model_cls(model_path)
        _CACHED_MODEL_PATH = model_path
        return _CACHED_MODEL
    except Exception:
        return model_path


def transcribe_notes(
    audio_path: Path,
    source: Literal["bass", "other"],
    onset_threshold: float = 0.5,
    frame_threshold: float = 0.3,
    minimum_note_length_ms: float = 80.0,
) -> list[NoteEvent]:
    """Transcribe note events from a separated stem ('bass' or 'other') via Basic Pitch."""
    icassp_model_path, model_cls, predict = _import_basic_pitch()
    model_path = _resolve_onnx_model_path(icassp_model_path)
    model_or_path = _get_cached_model(model_cls, model_path)

    # Bass stem benefits from a lower frequency range ceiling and slightly lower onset threshold
    if source == "bass":
        min_freq = 32.0
        max_freq = 400.0
    else:
        min_freq = 65.0
        max_freq = 2100.0

    _, _, note_events = predict(
        str(audio_path),
        model_or_model_path=model_or_path,
        onset_threshold=onset_threshold,
        frame_threshold=frame_threshold,
        minimum_note_length=minimum_note_length_ms,
        minimum_frequency=min_freq,
        maximum_frequency=max_freq,
    )

    events: list[NoteEvent] = []
    for raw in note_events:
        start_t = float(raw[0])
        end_t = float(raw[1])
        pitch_midi = int(raw[2])
        amplitude = float(raw[3])

        if end_t <= start_t or not (0 <= pitch_midi <= 127):
            continue

        pitch_name, pitch_class = midi_to_pitch_name(pitch_midi)
        events.append(
            NoteEvent(
                pitch_midi=pitch_midi,
                pitch_name=pitch_name,
                pitch_class=pitch_class,
                start=round(start_t, 4),
                end=round(end_t, 4),
                duration=round(end_t - start_t, 4),
                amplitude=round(max(0.0, min(1.0, amplitude)), 4),
                source=source,
            )
        )

    events.sort(key=lambda ev: (ev.start, ev.pitch_midi))
    return events

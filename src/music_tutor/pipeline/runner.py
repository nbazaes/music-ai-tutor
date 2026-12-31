"""Pipeline orchestrator for steps 1 to 4 with local content-hash caching."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path

import librosa

from music_tutor.cache import DEFAULT_CACHE_DIR, get_song_cache_dir
from music_tutor.models import SongAnalysis
from music_tutor.pipeline.chords import ChordBackend, detect_chords
from music_tutor.pipeline.fusion import fuse_song_analysis
from music_tutor.pipeline.key import estimate_key
from music_tutor.pipeline.notes import transcribe_notes
from music_tutor.pipeline.separation import separate_stems
from music_tutor.pipeline.structure import analyze_structure


def _notify(callback: Callable[[str], None] | None, message: str) -> None:
    if callback is not None:
        callback(message)


def analyze_song(
    audio_path: Path,
    chord_backend: ChordBackend = "cqt",
    cache_root: Path = DEFAULT_CACHE_DIR,
    use_cache: bool = True,
    device: str = "cpu",
    override_key: str | None = None,
    on_progress: Callable[[str], None] | None = None,
) -> SongAnalysis:
    """Execute steps 1-4 on an audio file and return the bar-level SongAnalysis."""
    song_id, song_cache_dir = get_song_cache_dir(audio_path, cache_root=cache_root)
    key_tag = f"_{override_key.replace(' ', '_').replace('#', 's')}" if override_key else ""
    cached_json = song_cache_dir / f"analysis_{chord_backend}{key_tag}.json"

    if use_cache and cached_json.exists():
        _notify(on_progress, f"Usando análisis en caché ({song_id})")
        return SongAnalysis.model_validate_json(cached_json.read_text(encoding="utf-8"))

    duration = float(librosa.get_duration(path=str(audio_path)))

    # Step 1: Demucs stem separation
    _notify(on_progress, "Paso 1/4: Separando pistas con Demucs (htdemucs)...")
    stems = separate_stems(
        audio_path=audio_path,
        stems_dir=song_cache_dir / "stems",
        device=device,
        use_cache=use_cache,
    )

    # Step 2: Structure, tempo, beats, downbeats with all-in-one-infer
    _notify(on_progress, "Paso 2/4: Detectando tempo, compases y secciones (all-in-one-infer)...")
    structure = analyze_structure(
        stems=stems,
        work_dir=song_cache_dir / "structure",
        identifier=song_id,
        device=device,
    )

    # Step 3a: Chord recognition on harmonic mix (bass + other)
    _notify(on_progress, f"Paso 3/4: Detectando acordes ({chord_backend}), notas (Basic Pitch) y tonalidad (librosa)...")
    chord_result = detect_chords(stems.harmonic, backend=chord_backend)

    # Step 3b: Basic Pitch note transcription on bass and other stems
    bass_events = transcribe_notes(stems.bass, source="bass")
    other_events = transcribe_notes(stems.other, source="other")

    # Step 3c: Global key estimation with librosa on harmonic mix
    key_estimate = estimate_key(stems.harmonic)

    # Step 4: Bar-level fusion
    _notify(on_progress, "Paso 4/4: Fusionando bajo, notas, acordes y confianza por compás...")
    analysis = fuse_song_analysis(
        song_id=song_id,
        filename=audio_path.name,
        duration=duration,
        bpm=structure.bpm,
        beats=structure.beats,
        downbeats=structure.downbeats,
        key=key_estimate,
        sections=structure.sections,
        bass_events=bass_events,
        other_events=other_events,
        chord_result=chord_result,
        override_key=override_key,
        metadata={
            "chord_backend": chord_result.backend,
            "demucs_model": "htdemucs",
            "structure_model": "all-in-one-infer/harmonix-all",
            "note_model": "basic-pitch/onnx",
            "key_model": "librosa/krumhansl-schmuckler",
        },
    )

    cached_json.write_text(
        json.dumps(analysis.model_dump(mode="json"), indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    return analysis

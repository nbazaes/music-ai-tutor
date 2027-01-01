"""Pipeline orchestrator for steps 1 to 4 with local content-hash caching."""

from __future__ import annotations

import gc
import json
from collections.abc import Callable
from pathlib import Path

import librosa

from music_tutor.cache import DEFAULT_CACHE_DIR, get_song_cache_dir
from music_tutor.models import SongAnalysis
from music_tutor.pipeline.chords import ChordBackend, detect_chords
from music_tutor.pipeline.fusion import fuse_song_analysis
from music_tutor.pipeline.key import estimate_key, estimate_key_from_chroma
from music_tutor.pipeline.notes import transcribe_notes
from music_tutor.pipeline.separation import separate_stems
from music_tutor.pipeline.structure import analyze_structure
from music_tutor.settings import AnalysisProfile, detect_hardware


def _notify(callback: Callable[[str], None] | None, message: str) -> None:
    if callback is not None:
        callback(message)


def resolve_device(device: str = "auto") -> str:
    """Resolve 'auto' to 'cuda' when available, otherwise 'cpu'."""
    clean = (device or "auto").strip().lower()
    if clean == "auto":
        detected, _ = detect_hardware()
        return detected
    if clean == "cuda":
        detected, _ = detect_hardware()
        return "cuda" if detected == "cuda" else "cpu"
    return "cpu"


def _release_gpu_memory(device: str) -> None:
    """Free cached VRAM between heavy models so 4 GB GPUs (e.g. GTX 1650) never OOM."""
    gc.collect()
    if device == "cuda":
        try:
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:
            pass


def _profile_models(profile: AnalysisProfile) -> tuple[str, float | None, str]:
    """Return (demucs_model, demucs_overlap, structure_model) for the chosen quality profile."""
    if profile == "fast":
        return "mdx_q", 0.1, "harmonix-fold0"
    return "htdemucs", None, "harmonix-all"


def analyze_song(
    audio_path: Path,
    chord_backend: ChordBackend = "cqt",
    cache_root: Path = DEFAULT_CACHE_DIR,
    use_cache: bool = True,
    device: str = "auto",
    profile: AnalysisProfile = "max",
    override_key: str | None = None,
    on_progress: Callable[[str], None] | None = None,
) -> SongAnalysis:
    """Execute steps 1-4 on an audio file and return the bar-level SongAnalysis."""
    resolved_device = resolve_device(device)
    demucs_model, demucs_overlap, structure_model = _profile_models(profile)

    song_id, song_cache_dir = get_song_cache_dir(audio_path, cache_root=cache_root)
    key_tag = f"_{override_key.replace(' ', '_').replace('#', 's')}" if override_key else ""
    profile_tag = f"_{profile}" if profile != "max" else ""
    cached_json = song_cache_dir / f"analysis_{chord_backend}{profile_tag}{key_tag}.json"

    if use_cache and cached_json.exists():
        _notify(on_progress, f"Usando análisis en caché ({song_id})")
        return SongAnalysis.model_validate_json(cached_json.read_text(encoding="utf-8"))

    duration = float(librosa.get_duration(path=str(audio_path)))
    stems_dir = song_cache_dir / ("stems" if demucs_model == "htdemucs" else f"stems_{demucs_model}")
    device_label = resolved_device.upper()

    # Step 1: Demucs stem separation
    _notify(on_progress, f"Paso 1/4: Separando pistas con Demucs ({demucs_model} · {device_label})...")
    stems = separate_stems(
        audio_path=audio_path,
        stems_dir=stems_dir,
        model=demucs_model,
        device=resolved_device,
        overlap=demucs_overlap,
        use_cache=use_cache,
    )
    _release_gpu_memory(resolved_device)

    # Step 2: Structure, tempo, beats, downbeats with all-in-one-infer
    _notify(
        on_progress,
        f"Paso 2/4: Detectando tempo, compases y secciones ({structure_model} · {device_label})...",
    )
    structure = analyze_structure(
        stems=stems,
        work_dir=song_cache_dir / f"structure_{structure_model}",
        identifier=song_id,
        device=resolved_device,
        model=structure_model,
    )
    _release_gpu_memory(resolved_device)

    # Step 3a: Chord recognition on harmonic mix (bass + other)
    _notify(on_progress, f"Paso 3/4: Detectando acordes ({chord_backend})...")
    chord_result = detect_chords(stems.harmonic, backend=chord_backend)

    # Step 3b: Basic Pitch note transcription on bass and other stems
    _notify(on_progress, "Paso 3/4: Transcribiendo notas de bajo y armonía (Basic Pitch)...")
    bass_events = transcribe_notes(stems.bass, source="bass")
    other_events = transcribe_notes(stems.other, source="other")

    # Step 3c: Global key estimation reusing CQT chroma when available (avoids duplicate HPSS+CQT)
    _notify(on_progress, "Paso 3/4: Estimando tonalidad global...")
    if chord_result.frame_chroma is not None and chord_result.frame_chroma.size > 0:
        key_estimate = estimate_key_from_chroma(chord_result.frame_chroma)
    else:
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
            "analysis_profile": profile,
            "device": resolved_device,
            "demucs_model": demucs_model,
            "structure_model": f"all-in-one-infer/{structure_model}",
            "note_model": "basic-pitch/onnx",
            "key_model": "librosa/krumhansl-schmuckler",
        },
    )

    cached_json.write_text(
        json.dumps(analysis.model_dump(mode="json"), indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    return analysis

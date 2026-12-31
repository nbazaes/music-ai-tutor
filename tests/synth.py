"""Synthetic audio generator for deterministic chord and fusion tests."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf


def midi_to_hz(midi_note: int) -> float:
    """Convert a MIDI note number to frequency in Hz."""
    return 440.0 * (2.0 ** ((midi_note - 69) / 12.0))


def synthesize_tone(
    midi_note: int,
    duration: float,
    sr: int = 22050,
    amplitude: float = 0.25,
) -> np.ndarray:
    """Synthesize a warm harmonic tone (fundamental + gentle overtones) with ADSR envelope."""
    n_samples = int(round(duration * sr))
    t = np.arange(n_samples, dtype=np.float64) / sr
    freq = midi_to_hz(midi_note)

    # Fundamental + 2nd/3rd harmonics for realistic CQT / Basic Pitch response
    wave = (
        1.0 * np.sin(2.0 * np.pi * freq * t)
        + 0.35 * np.sin(2.0 * np.pi * 2.0 * freq * t)
        + 0.15 * np.sin(2.0 * np.pi * 3.0 * freq * t)
    )

    # Smooth fade-in and fade-out to avoid clicks
    fade_samples = min(int(0.02 * sr), n_samples // 4)
    if fade_samples > 0:
        env = np.ones(n_samples, dtype=np.float64)
        env[:fade_samples] = np.linspace(0.0, 1.0, fade_samples)
        env[-fade_samples:] = np.linspace(1.0, 0.0, fade_samples)
        wave = wave * env

    peak = float(np.max(np.abs(wave)))
    if peak > 0:
        wave = (wave / peak) * amplitude
    return wave


def synthesize_progression_wav(
    path: Path,
    bars_midi: list[tuple[list[int], list[int]]],
    bar_duration: float = 2.0,
    sr: int = 22050,
) -> tuple[Path, list[float]]:
    """Synthesize a multi-bar progression WAV from (bass_midis, chord_midis) per bar.

    Returns (wav_path, downbeat_timestamps).
    """
    segments: list[np.ndarray] = []
    downbeats: list[float] = []

    for idx, (bass_midis, chord_midis) in enumerate(bars_midi):
        downbeats.append(idx * bar_duration)
        n_samples = int(round(bar_duration * sr))
        bar_wave = np.zeros(n_samples, dtype=np.float64)

        for note in bass_midis:
            bar_wave += synthesize_tone(note, bar_duration, sr=sr, amplitude=0.35)
        for note in chord_midis:
            bar_wave += synthesize_tone(note, bar_duration, sr=sr, amplitude=0.22)

        peak = float(np.max(np.abs(bar_wave)))
        if peak > 0.9:
            bar_wave = bar_wave * (0.9 / peak)
        segments.append(bar_wave)

    full = np.concatenate(segments) if segments else np.zeros(sr, dtype=np.float64)
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(path), full.astype(np.float32), sr)
    return path, downbeats

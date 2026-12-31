"""Step 1: Audio source separation with Demucs (htdemucs via demucs-infer)."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import soundfile as sf


@dataclass(frozen=True)
class SeparatedStems:
    """Paths to separated Demucs stems plus a harmonic (bass + other) mix."""

    bass: Path
    drums: Path
    other: Path
    vocals: Path
    harmonic: Path
    sample_rate: int


def _save_tensor_wav(tensor, out_path: Path, sample_rate: int) -> None:
    """Write a PyTorch (channels, samples) or (samples,) tensor to float32 WAV."""
    arr = tensor.detach().cpu().numpy().astype(np.float32)
    if arr.ndim == 2:
        arr = arr.T  # soundfile expects (samples, channels)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), arr, sample_rate)


def separate_stems(
    audio_path: Path,
    stems_dir: Path,
    model: str = "htdemucs",
    device: str = "cpu",
    use_cache: bool = True,
) -> SeparatedStems:
    """Separate an audio file into bass, drums, other, vocals, and harmonic (bass+other)."""
    stem_names = ("bass", "drums", "other", "vocals")
    paths = {name: stems_dir / f"{name}.wav" for name in stem_names}
    harmonic_path = stems_dir / "harmonic.wav"

    if use_cache and all(p.exists() for p in paths.values()) and harmonic_path.exists():
        info = sf.info(str(paths["bass"]))
        return SeparatedStems(
            bass=paths["bass"],
            drums=paths["drums"],
            other=paths["other"],
            vocals=paths["vocals"],
            harmonic=harmonic_path,
            sample_rate=info.samplerate,
        )

    from demucs_infer import DemucsSeparator

    stems_dir.mkdir(parents=True, exist_ok=True)
    separator = DemucsSeparator(model=model, device=device)
    try:
        _, stems = separator.separate(str(audio_path))
        sr = int(separator.samplerate)
    finally:
        separator.close()

    for name in stem_names:
        if name not in stems:
            raise RuntimeError(f"Expected stem '{name}' missing from Demucs output: {list(stems)}")
        _save_tensor_wav(stems[name], paths[name], sr)

    # Create harmonic-only mix (bass + other) for cleaner chord & key estimation
    harmonic_tensor = stems["bass"] + stems["other"]
    peak = float(harmonic_tensor.abs().max().item())
    if peak > 0.99:
        harmonic_tensor = harmonic_tensor * (0.99 / peak)
    _save_tensor_wav(harmonic_tensor, harmonic_path, sr)

    return SeparatedStems(
        bass=paths["bass"],
        drums=paths["drums"],
        other=paths["other"],
        vocals=paths["vocals"],
        harmonic=harmonic_path,
        sample_rate=sr,
    )

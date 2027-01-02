"""Content-addressed local cache for separated stems and analysis outputs."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path


def resolve_default_cache_dir() -> Path:
    """Resolve the cache root from MUSIC_TUTOR_CACHE_DIR or fall back to .cache/music_tutor."""
    configured = os.environ.get("MUSIC_TUTOR_CACHE_DIR", "").strip()
    if configured:
        return Path(configured)
    return Path(".cache") / "music_tutor"


DEFAULT_CACHE_DIR = resolve_default_cache_dir()


def compute_file_hash(audio_path: Path, length: int = 16) -> str:
    """Compute a short SHA-256 hex digest for an audio file."""
    hasher = hashlib.sha256()
    with audio_path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            hasher.update(chunk)
    return hasher.hexdigest()[:length]


def get_song_cache_dir(audio_path: Path, cache_root: Path = DEFAULT_CACHE_DIR) -> tuple[str, Path]:
    """Return (song_id, cache_dir) creating the cache directory if needed."""
    song_id = compute_file_hash(audio_path)
    song_dir = cache_root / song_id
    song_dir.mkdir(parents=True, exist_ok=True)
    return song_id, song_dir

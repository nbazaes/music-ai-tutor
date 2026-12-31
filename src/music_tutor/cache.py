"""Content-addressed local cache for separated stems and analysis outputs."""

from __future__ import annotations

import hashlib
from pathlib import Path

DEFAULT_CACHE_DIR = Path(".cache") / "music_tutor"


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

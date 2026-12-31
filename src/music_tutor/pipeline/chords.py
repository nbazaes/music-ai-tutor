"""Step 3a: Chord recognition (CQT + Viterbi HMM primary, sonic-annotator Chordino fallback/optional)."""

from __future__ import annotations

import csv
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import librosa
import numpy as np

from music_tutor.models import ChordCandidate

PITCH_CLASSES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]

# Chord quality templates: (suffix, intervals_semitones, weights)
# Slight down-weighting on 7ths keeps triads clean when 7th energy is weak,
# while still recognizing genuine 7th chords when the 7th is clearly present.
CHORD_TEMPLATES_SPEC: list[tuple[str, str, tuple[int, ...], tuple[float, ...]]] = [
    ("", "major", (0, 4, 7), (1.0, 0.88, 0.92)),
    ("m", "minor", (0, 3, 7), (1.0, 0.88, 0.92)),
    ("7", "dominant7", (0, 4, 7, 10), (1.0, 0.85, 0.85, 0.82)),
    ("maj7", "major7", (0, 4, 7, 11), (1.0, 0.85, 0.85, 0.82)),
    ("m7", "minor7", (0, 3, 7, 10), (1.0, 0.85, 0.85, 0.82)),
    ("m6", "minor6", (0, 3, 7, 9), (1.0, 0.85, 0.85, 0.80)),
    ("m9", "minor9", (0, 3, 7, 10, 2), (1.0, 0.84, 0.84, 0.78, 0.78)),
    ("dim", "diminished", (0, 3, 6), (1.0, 0.88, 0.88)),
    ("aug", "augmented", (0, 4, 8), (1.0, 0.88, 0.88)),
    ("sus4", "sus4", (0, 5, 7), (1.0, 0.85, 0.90)),
    ("sus2", "sus2", (0, 2, 7), (1.0, 0.85, 0.90)),
]

ChordBackend = Literal["cqt", "chordino", "auto"]


@dataclass(frozen=True)
class ChordVocabularyEntry:
    label: str
    root: str
    quality: str
    template: np.ndarray


@dataclass(frozen=True)
class ChordSegment:
    """A time-aligned chord segment from a chord extractor."""

    start: float
    end: float
    chord: str
    root: str
    quality: str
    confidence: float


@dataclass(frozen=True)
class ChordDetectionResult:
    """Output of chord detection: frame-level likelihoods & cosine similarities + decoded segments."""

    backend: str
    segments: list[ChordSegment]
    frame_times: np.ndarray
    frame_probs: np.ndarray  # shape (N_vocab, T) or empty for external segment-only backends
    vocab: list[ChordVocabularyEntry]
    frame_similarities: np.ndarray | None = None  # raw cosine similarities (N_vocab, T)
    frame_chroma: np.ndarray | None = None  # L2-normalized chroma (12, T)


def build_chord_vocabulary() -> list[ChordVocabularyEntry]:
    """Build normalized L2 chord templates for all 12 roots x qualities + N (no chord)."""
    entries: list[ChordVocabularyEntry] = []
    for root_idx, root_name in enumerate(PITCH_CLASSES):
        for suffix, quality, intervals, weights in CHORD_TEMPLATES_SPEC:
            vec = np.zeros(12, dtype=np.float64)
            for interval, weight in zip(intervals, weights, strict=True):
                vec[(root_idx + interval) % 12] = weight
            norm = float(np.linalg.norm(vec))
            if norm > 0:
                vec = vec / norm
            entries.append(
                ChordVocabularyEntry(
                    label=f"{root_name}{suffix}",
                    root=root_name,
                    quality=quality,
                    template=vec,
                )
            )
    # Index -1: No chord ("N")
    entries.append(
        ChordVocabularyEntry(
            label="N",
            root="N",
            quality="none",
            template=np.full(12, 1.0 / np.sqrt(12.0), dtype=np.float64),
        )
    )
    return entries


CHORD_VOCAB = build_chord_vocabulary()
_TEMPLATE_MATRIX = np.vstack([entry.template for entry in CHORD_VOCAB])  # (V, 12)


def _viterbi_decode(log_probs: np.ndarray, self_transition_prob: float = 0.92) -> np.ndarray:
    """Decode most likely chord state sequence via log-space Viterbi HMM."""
    n_states, n_frames = log_probs.shape
    if n_frames == 0:
        return np.array([], dtype=np.int64)

    stay_log = float(np.log(self_transition_prob))
    switch_log = float(np.log((1.0 - self_transition_prob) / max(1, n_states - 1)))

    dp = np.zeros((n_states, n_frames), dtype=np.float64)
    backptr = np.zeros((n_states, n_frames), dtype=np.int64)
    dp[:, 0] = log_probs[:, 0]

    for t in range(1, n_frames):
        prev = dp[:, t - 1]
        best_prev_idx = int(np.argmax(prev))
        best_prev_val = float(prev[best_prev_idx])

        # For every state s, either stay in s or transition from best_prev_idx
        stay_scores = prev + stay_log
        switch_scores = np.full(n_states, best_prev_val + switch_log, dtype=np.float64)

        stay_mask = stay_scores >= switch_scores
        dp[:, t] = np.where(stay_mask, stay_scores, switch_scores) + log_probs[:, t]
        backptr[:, t] = np.where(stay_mask, np.arange(n_states), best_prev_idx)

    states = np.zeros(n_frames, dtype=np.int64)
    states[-1] = int(np.argmax(dp[:, -1]))
    for t in range(n_frames - 2, -1, -1):
        states[t] = backptr[states[t + 1], t + 1]
    return states


def detect_chords_cqt(
    audio_path: Path,
    sr: int = 22050,
    hop_length: int = 2048,
    silence_threshold: float = 1e-3,
) -> ChordDetectionResult:
    """Detect chords using harmonic CQT chroma + template similarity + Viterbi HMM."""
    y, sample_rate = librosa.load(str(audio_path), sr=sr, mono=True)
    if y.size == 0:
        return ChordDetectionResult(
            backend="cqt-hmm",
            segments=[],
            frame_times=np.array([], dtype=np.float64),
            frame_probs=np.zeros((len(CHORD_VOCAB), 0), dtype=np.float64),
            vocab=CHORD_VOCAB,
        )

    y_harm = librosa.effects.harmonic(y)
    chroma = librosa.feature.chroma_cqt(
        y=y_harm,
        sr=sample_rate,
        hop_length=hop_length,
        bins_per_octave=36,
    )
    rms = librosa.feature.rms(y=y, hop_length=hop_length)[0]
    n_frames = chroma.shape[1]
    frame_times = librosa.frames_to_time(np.arange(n_frames), sr=sample_rate, hop_length=hop_length)

    # Normalize chroma columns to L2 unit length
    norms = np.linalg.norm(chroma, axis=0, keepdims=True)
    chroma_norm = np.divide(chroma, np.maximum(norms, 1e-9))

    # Cosine similarity: (V, 12) @ (12, T) -> (V, T)
    similarities = _TEMPLATE_MATRIX @ chroma_norm

    # Penalize "N" when signal is active; boost "N" when signal is silent
    n_idx = len(CHORD_VOCAB) - 1
    similarities[n_idx, :] = np.where(rms[:n_frames] < silence_threshold, 1.0, 0.35)

    # Slight preference for simpler triads over extended chords when similarity is nearly tied
    def _penalty(quality: str) -> float:
        if quality in ("major", "minor", "none"):
            return 0.0
        if quality in ("dominant7", "major7", "minor7"):
            return 0.020
        return 0.035

    complexity_penalty = np.array(
        [_penalty(entry.quality) for entry in CHORD_VOCAB],
        dtype=np.float64,
    )[:, None]
    adjusted = similarities - complexity_penalty

    # Convert similarities to probabilities via temperature-scaled softmax
    temperature = 0.08
    scaled = (adjusted - np.max(adjusted, axis=0, keepdims=True)) / temperature
    exp_scores = np.exp(scaled)
    frame_probs = exp_scores / np.sum(exp_scores, axis=0, keepdims=True)

    log_probs = np.log(np.maximum(frame_probs, 1e-12))
    states = _viterbi_decode(log_probs)

    # Merge consecutive identical states into segments
    segments: list[ChordSegment] = []
    frame_dur = hop_length / float(sample_rate)
    if n_frames > 0:
        seg_start_idx = 0
        current_state = int(states[0])
        for i in range(1, n_frames + 1):
            if i == n_frames or int(states[i]) != current_state:
                entry = CHORD_VOCAB[current_state]
                seg_conf = float(np.mean(frame_probs[current_state, seg_start_idx:i]))
                start_t = float(frame_times[seg_start_idx])
                end_t = float(frame_times[i - 1] + frame_dur)
                segments.append(
                    ChordSegment(
                        start=round(start_t, 4),
                        end=round(end_t, 4),
                        chord=entry.label,
                        root=entry.root,
                        quality=entry.quality,
                        confidence=round(float(np.clip(seg_conf, 0.0, 1.0)), 4),
                    )
                )
                if i < n_frames:
                    seg_start_idx = i
                    current_state = int(states[i])

    return ChordDetectionResult(
        backend="cqt-hmm",
        segments=segments,
        frame_times=frame_times,
        frame_probs=frame_probs,
        vocab=CHORD_VOCAB,
        frame_similarities=adjusted,
        frame_chroma=chroma_norm,
    )


def parse_chord_symbol(symbol: str) -> tuple[str, str]:
    """Parse a chord symbol like 'Am7', 'F#maj7', 'C:min', 'N' into (root, quality)."""
    clean = symbol.strip()
    if not clean or clean.upper() in ("N", "X", "NONE"):
        return ("N", "none")

    # Normalize Chordino colon syntax if present (e.g. 'A:min' -> 'Am')
    if ":" in clean:
        root_part, qual_part = clean.split(":", 1)
        qual_part = qual_part.split("/")[0].lower()
        mapping = {
            "maj": "major",
            "min": "minor",
            "7": "dominant7",
            "maj7": "major7",
            "min7": "minor7",
            "dim": "diminished",
            "aug": "augmented",
            "sus4": "sus4",
            "sus2": "sus2",
        }
        return (root_part, mapping.get(qual_part, qual_part or "major"))

    base = clean.split("/")[0]
    if len(base) >= 2 and base[1] in ("#", "b"):
        root, suffix = base[:2], base[2:]
    else:
        root, suffix = base[:1], base[1:]

    suffix_map = {
        "": "major",
        "m": "minor",
        "7": "dominant7",
        "maj7": "major7",
        "m7": "minor7",
        "dim": "diminished",
        "aug": "augmented",
        "sus4": "sus4",
        "sus2": "sus2",
    }
    return (root, suffix_map.get(suffix, suffix or "major"))


def is_sonic_annotator_available() -> bool:
    """Return True if sonic-annotator binary is available on PATH."""
    return shutil.which("sonic-annotator") is not None


def detect_chords_chordino(audio_path: Path, duration: float | None = None) -> ChordDetectionResult:
    """Run Chordino via sonic-annotator CLI (fallback/optional external backend)."""
    if not is_sonic_annotator_available():
        raise RuntimeError(
            "sonic-annotator is not installed on PATH. Install sonic-annotator and the "
            "nnls-chroma Vamp plugin, or use --chord-backend cqt."
        )

    with tempfile.TemporaryDirectory() as tmpdir:
        csv_out = Path(tmpdir) / "chords.csv"
        cmd = [
            "sonic-annotator",
            "-d",
            "vamp:nnls-chroma:chordino:simplechord",
            str(audio_path),
            "-w",
            "csv",
            "--csv-one-file",
            str(csv_out),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode != 0 or not csv_out.exists():
            raise RuntimeError(
                f"sonic-annotator failed (code {proc.returncode}): {proc.stderr.strip()}"
            )

        raw_points: list[tuple[float, str]] = []
        with csv_out.open("r", encoding="utf-8") as fh:
            reader = csv.reader(fh)
            for row in reader:
                if len(row) < 3:
                    continue
                try:
                    ts = float(row[1])
                except ValueError:
                    continue
                label = row[2].strip().strip('"')
                raw_points.append((ts, label))

    if duration is None:
        duration = float(librosa.get_duration(path=str(audio_path)))

    segments: list[ChordSegment] = []
    for idx, (start_t, label) in enumerate(raw_points):
        end_t = raw_points[idx + 1][0] if idx + 1 < len(raw_points) else duration
        root, quality = parse_chord_symbol(label)
        segments.append(
            ChordSegment(
                start=round(start_t, 4),
                end=round(max(start_t, end_t), 4),
                chord=label,
                root=root,
                quality=quality,
                confidence=0.75,
            )
        )

    return ChordDetectionResult(
        backend="chordino-sonic-annotator",
        segments=segments,
        frame_times=np.array([], dtype=np.float64),
        frame_probs=np.zeros((0, 0), dtype=np.float64),
        vocab=[],
    )


def detect_chords(
    audio_path: Path,
    backend: ChordBackend = "cqt",
) -> ChordDetectionResult:
    """Detect chords with the chosen backend ('cqt' primary, 'chordino' optional/fallback)."""
    if backend == "chordino":
        return detect_chords_chordino(audio_path)

    if backend == "auto":
        try:
            return detect_chords_cqt(audio_path)
        except Exception:
            if is_sonic_annotator_available():
                return detect_chords_chordino(audio_path)
            raise

    return detect_chords_cqt(audio_path)


def chroma_for_window(
    result: ChordDetectionResult,
    start: float,
    end: float,
) -> np.ndarray | None:
    """Return mean 12-bin chroma vector for [start, end], or None if unavailable."""
    if result.frame_chroma is None or result.frame_chroma.size == 0 or result.frame_times.size == 0:
        return None
    mask = (result.frame_times >= start) & (result.frame_times < end)
    if not np.any(mask):
        nearest = int(np.argmin(np.abs(result.frame_times - 0.5 * (start + end))))
        return result.frame_chroma[:, nearest]
    return np.mean(result.frame_chroma[:, mask], axis=1)


def candidates_for_window(
    result: ChordDetectionResult,
    start: float,
    end: float,
    top_k: int = 3,
) -> list[ChordCandidate]:
    """Aggregate top-k chord candidates and calibrated acoustic scores for [start, end]."""
    if result.frame_probs.size > 0 and result.frame_times.size > 0:
        mask = (result.frame_times >= start) & (result.frame_times < end)
        if not np.any(mask):
            nearest = int(np.argmin(np.abs(result.frame_times - 0.5 * (start + end))))
            window_probs = result.frame_probs[:, nearest]
            window_sims = (
                result.frame_similarities[:, nearest]
                if result.frame_similarities is not None
                else None
            )
        else:
            window_probs = np.mean(result.frame_probs[:, mask], axis=1)
            window_sims = (
                np.mean(result.frame_similarities[:, mask], axis=1)
                if result.frame_similarities is not None
                else None
            )

        # Rank by adjusted cosine similarity when available (less diluted across 130+ templates)
        ranking_vec = window_sims if window_sims is not None else window_probs
        top_indices = np.argsort(ranking_vec)[::-1][:top_k]
        candidates: list[ChordCandidate] = []
        for idx in top_indices:
            entry = result.vocab[int(idx)]
            if window_sims is not None:
                # Map cosine similarity [0.45, 0.96] -> [0.0, 1.0] acoustic fit
                sim_val = float(window_sims[int(idx)])
                score = float(np.clip((sim_val - 0.45) / 0.51, 0.0, 1.0))
            else:
                score = float(np.clip(window_probs[int(idx)], 0.0, 1.0))
            candidates.append(
                ChordCandidate(
                    chord=entry.label,
                    root=entry.root,
                    quality=entry.quality,
                    score=round(score, 4),
                )
            )
        return candidates

    # Segment-only fallback (e.g., sonic-annotator Chordino)
    durations: dict[str, float] = {}
    meta: dict[str, tuple[str, str]] = {}
    total_overlap = 0.0
    for seg in result.segments:
        ov = max(0.0, min(end, seg.end) - max(start, seg.start))
        if ov > 0:
            durations[seg.chord] = durations.get(seg.chord, 0.0) + ov
            meta[seg.chord] = (seg.root, seg.quality)
            total_overlap += ov

    if total_overlap <= 0:
        return [ChordCandidate(chord="N", root="N", quality="none", score=0.0)]

    ranked = sorted(durations.items(), key=lambda item: item[1], reverse=True)[:top_k]
    return [
        ChordCandidate(
            chord=chord,
            root=meta[chord][0],
            quality=meta[chord][1],
            score=round(dur / total_overlap, 4),
        )
        for chord, dur in ranked
    ]

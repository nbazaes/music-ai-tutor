"""Step 3c: Global musical key estimation, relative-key disambiguation, and manual override."""

from __future__ import annotations

import re
from pathlib import Path
from typing import TYPE_CHECKING, Literal

import librosa
import numpy as np

from music_tutor.models import KeyCandidate, KeyEstimate
from music_tutor.theory import PITCH_CLASS_TO_SEMITONE, pitch_class_table_for_key

if TYPE_CHECKING:
    from music_tutor.models import BarAnalysis

PITCH_CLASSES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]

# Krumhansl-Kessler / Temperley hybrid key profiles (C major / C minor)
MAJOR_PROFILE = np.array(
    [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
    dtype=np.float64,
)
MINOR_PROFILE = np.array(
    [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
    dtype=np.float64,
)

RELATIVE_AMBIGUITY_MARGIN = 0.08


def _normalize_profile(profile: np.ndarray) -> np.ndarray:
    centered = profile - np.mean(profile)
    norm = np.linalg.norm(centered)
    return centered / norm if norm > 0 else centered


_MAJOR_NORM = _normalize_profile(MAJOR_PROFILE)
_MINOR_NORM = _normalize_profile(MINOR_PROFILE)


def _relative_tonic_and_mode(tonic: str, mode: Literal["major", "minor"]) -> tuple[str, Literal["major", "minor"]]:
    semi = PITCH_CLASS_TO_SEMITONE[tonic]
    table = pitch_class_table_for_key(tonic, mode)
    if mode == "major":
        rel_semi = (semi - 3) % 12
        return table[rel_semi], "minor"
    rel_semi = (semi + 3) % 12
    return table[rel_semi], "major"


def parse_key_string(key_str: str) -> KeyEstimate:
    """Parse a user-supplied key like 'C# minor', 'C#m', 'Eb major', 'E', 'Am'."""
    raw = key_str.strip()
    match = re.match(r"^([A-Ga-g][#b]?)\s*(.*)$", raw)
    if not match:
        raise ValueError(f"Tonalidad no reconocida: '{key_str}'. Usa p. ej. 'C# minor', 'C#m' o 'E major'.")

    tonic_raw = match.group(1)
    tonic = tonic_raw[0].upper() + tonic_raw[1:]
    if tonic not in PITCH_CLASS_TO_SEMITONE:
        raise ValueError(f"Tónica no válida: '{tonic}'")

    mode_part = match.group(2).strip().lower()
    if mode_part in ("m", "min", "minor", "menor", "-"):
        mode: Literal["major", "minor"] = "minor"
    elif mode_part in ("", "maj", "major", "mayor"):
        mode = "major"
    else:
        raise ValueError(f"Modo no reconocido en '{key_str}'. Usa 'major'/'mayor' o 'minor'/'menor'/'m'.")

    rel_tonic, rel_mode = _relative_tonic_and_mode(tonic, mode)
    key_label = f"{tonic} {mode}"
    rel_label = f"{rel_tonic} {rel_mode}"

    return KeyEstimate(
        key=key_label,
        tonic=tonic,
        mode=mode,
        confidence=1.0,
        relative_key=rel_label,
        candidates=[KeyCandidate(key=key_label, tonic=tonic, mode=mode, confidence=1.0)],
        ambiguous_relative=False,
        user_override=True,
    )


def estimate_key_from_chroma(chroma: np.ndarray) -> KeyEstimate:
    """Estimate global key from a (12, T) chromagram matrix, including its relative candidate."""
    if chroma.ndim != 2 or chroma.shape[0] != 12 or chroma.shape[1] == 0:
        return KeyEstimate(
            key="C major",
            tonic="C",
            mode="major",
            confidence=0.0,
            relative_key="A minor",
            candidates=[
                KeyCandidate(key="C major", tonic="C", mode="major", confidence=0.0),
                KeyCandidate(key="A minor", tonic="A", mode="minor", confidence=0.0),
            ],
            ambiguous_relative=True,
        )

    chroma_sum = np.mean(chroma, axis=1).astype(np.float64)
    if float(np.sum(chroma_sum)) <= 1e-9:
        return KeyEstimate(
            key="C major",
            tonic="C",
            mode="major",
            confidence=0.0,
            relative_key="A minor",
            candidates=[
                KeyCandidate(key="C major", tonic="C", mode="major", confidence=0.0),
                KeyCandidate(key="A minor", tonic="A", mode="minor", confidence=0.0),
            ],
            ambiguous_relative=True,
        )

    chroma_norm = _normalize_profile(chroma_sum)

    scores: list[tuple[float, int, Literal["major", "minor"]]] = []
    score_lookup: dict[tuple[int, str], float] = {}
    for root in range(12):
        maj_corr = float(np.dot(chroma_norm, np.roll(_MAJOR_NORM, root)))
        min_corr = float(np.dot(chroma_norm, np.roll(_MINOR_NORM, root)))
        scores.append((maj_corr, root, "major"))
        scores.append((min_corr, root, "minor"))
        score_lookup[(root, "major")] = maj_corr
        score_lookup[(root, "minor")] = min_corr

    scores.sort(key=lambda item: item[0], reverse=True)
    best_corr, best_root, best_mode = scores[0]
    second_corr = scores[1][0]

    def _corr_to_conf(corr: float, other_corr: float) -> float:
        raw_conf = max(0.0, corr)
        margin = max(0.0, corr - other_corr)
        return round(float(np.clip(0.65 * raw_conf + 0.35 * min(1.0, margin * 3.0), 0.0, 1.0)), 3)

    tonic = PITCH_CLASSES[best_root]
    rel_tonic, rel_mode = _relative_tonic_and_mode(tonic, best_mode)
    rel_root = PITCH_CLASS_TO_SEMITONE[rel_tonic]
    rel_corr = score_lookup[(rel_root, rel_mode)]

    best_conf = _corr_to_conf(best_corr, second_corr)
    rel_conf = _corr_to_conf(rel_corr, best_corr)

    best_label = f"{tonic} {best_mode}"
    rel_label = f"{rel_tonic} {rel_mode}"

    return KeyEstimate(
        key=best_label,
        tonic=tonic,
        mode=best_mode,
        confidence=best_conf,
        relative_key=rel_label,
        candidates=[
            KeyCandidate(key=best_label, tonic=tonic, mode=best_mode, confidence=best_conf),
            KeyCandidate(key=rel_label, tonic=rel_tonic, mode=rel_mode, confidence=rel_conf),
        ],
        ambiguous_relative=abs(best_conf - rel_conf) < RELATIVE_AMBIGUITY_MARGIN,
    )


def _chord_matches_tonic_family(chord_symbol: str, tonic_semi: int, mode: Literal["major", "minor"]) -> bool:
    """Return True if chord_symbol belongs to the tonic triad family (e.g. C#m/C#m7/C#m9 for C# minor)."""
    base = chord_symbol.split("/", 1)[0].strip()
    if not base or base == "N":
        return False
    match = re.match(r"^([A-G][#b]?)(.*)$", base)
    if not match:
        return False
    root_semi = PITCH_CLASS_TO_SEMITONE.get(match.group(1))
    if root_semi != tonic_semi:
        return False
    rest = match.group(2).lower()
    if "sus" in rest or "dim" in rest or "aug" in rest:
        return False
    is_minor = rest.startswith("m") and not rest.startswith("maj")
    return is_minor if mode == "minor" else not is_minor


def disambiguate_relative_key(
    key_est: KeyEstimate,
    bars: list[BarAnalysis],
) -> KeyEstimate:
    """Tie-break a key against its relative major/minor using section starts/ends, phrases, and durations.

    Does not alter keys explicitly overridden by the user.
    """
    if key_est.user_override or not bars:
        return key_est

    primary_tonic = key_est.tonic
    primary_mode = key_est.mode
    rel_tonic, rel_mode = _relative_tonic_and_mode(primary_tonic, primary_mode)

    pair: list[tuple[str, Literal["major", "minor"], float]] = [
        (primary_tonic, primary_mode, key_est.confidence),
        (
            rel_tonic,
            rel_mode,
            next((c.confidence for c in key_est.candidates if c.tonic == rel_tonic and c.mode == rel_mode), max(0.0, key_est.confidence - 0.1)),
        ),
    ]

    # Collect section/phrase boundaries (section changes + 4-bar phrase starts) and chord durations
    sec_starts: list[str] = []
    sec_ends: list[str] = []
    phrase_starts: list[str] = []
    chord_spans: list[tuple[str, float]] = []

    prev_section: str | None = None
    last_chord: str | None = None
    for idx, bar in enumerate(bars):
        slots = bar.chords if bar.chords else []
        if not slots:
            continue
        first_c = slots[0].chord
        if bar.section != prev_section:
            if last_chord is not None:
                sec_ends.append(last_chord)
            sec_starts.append(first_c)
            prev_section = bar.section
        if idx % 4 == 0:
            phrase_starts.append(first_c)
        for slot in slots:
            dur = max(0.0, slot.end - slot.start)
            chord_spans.append((slot.chord, dur))
            last_chord = slot.chord

    if last_chord is not None:
        sec_ends.append(last_chord)

    # Compute structural evidence for each of the two relative keys
    raw_struct: list[float] = []
    for tonic, mode, _ in pair:
        semi = PITCH_CLASS_TO_SEMITONE[tonic]
        s_starts = sum(1.0 for c in sec_starts if _chord_matches_tonic_family(c, semi, mode))
        s_ends = sum(1.0 for c in sec_ends if _chord_matches_tonic_family(c, semi, mode))
        p_starts = sum(1.0 for c in phrase_starts if _chord_matches_tonic_family(c, semi, mode))
        dur_sum = sum(d for c, d in chord_spans if _chord_matches_tonic_family(c, semi, mode))
        raw_struct.append((s_starts, s_ends, p_starts, dur_sum))  # type: ignore[arg-type]

    def _ratio(idx: int, col: int) -> float:
        a = raw_struct[0][col]  # type: ignore[index]
        b = raw_struct[1][col]  # type: ignore[index]
        total = a + b
        if total <= 1e-6:
            return 0.5
        return float(raw_struct[idx][col] / total)  # type: ignore[index]

    # If neither tonic appears in chords at all, keep original chroma estimate
    total_dur_both = raw_struct[0][3] + raw_struct[1][3]  # type: ignore[index]
    if total_dur_both <= 1e-6:
        return key_est

    # Combine chroma confidence (0.45) with structural/harmonic evidence (0.55)
    scored: list[KeyCandidate] = []
    for idx, (tonic, mode, chroma_conf) in enumerate(pair):
        struct_score = (
            0.35 * _ratio(idx, 0)  # section starts
            + 0.20 * _ratio(idx, 1)  # section ends
            + 0.15 * _ratio(idx, 2)  # 4-bar phrase starts
            + 0.30 * _ratio(idx, 3)  # total duration
        )
        # Scale structural evidence into the same confidence envelope as chroma
        combined = round(float(np.clip(0.45 * chroma_conf + 0.55 * struct_score, 0.0, 1.0)), 3)
        scored.append(
            KeyCandidate(
                key=f"{tonic} {mode}",
                tonic=tonic,
                mode=mode,
                confidence=combined,
            )
        )

    scored.sort(key=lambda c: c.confidence, reverse=True)
    winner, runner_up = scored[0], scored[1]
    ambiguous = abs(winner.confidence - runner_up.confidence) < RELATIVE_AMBIGUITY_MARGIN

    return KeyEstimate(
        key=winner.key,
        tonic=winner.tonic,
        mode=winner.mode,
        confidence=winner.confidence,
        relative_key=runner_up.key,
        candidates=[winner, runner_up],
        ambiguous_relative=ambiguous,
        user_override=False,
    )


def estimate_key(audio_path: Path, sr: int = 22050) -> KeyEstimate:
    """Load audio and estimate its global key with librosa CQT chroma."""
    y, sample_rate = librosa.load(str(audio_path), sr=sr, mono=True)
    if y.size == 0:
        return estimate_key_from_chroma(np.zeros((12, 0)))

    y_harm = librosa.effects.harmonic(y)
    chroma = librosa.feature.chroma_cqt(y=y_harm, sr=sample_rate)
    return estimate_key_from_chroma(chroma)

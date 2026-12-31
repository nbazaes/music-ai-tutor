"""Chord evaluation decomposing root, triad quality, extensions, and confidence calibration."""

from __future__ import annotations

import re
from dataclasses import dataclass

from music_tutor.theory import PITCH_CLASS_TO_SEMITONE


@dataclass(frozen=True)
class ParsedChord:
    """Structured harmonic decomposition of a chord symbol."""

    raw: str
    root_pc: int | None
    triad_quality: str  # major, minor, power, sus2, sus4, dim, aug, none
    extensions: frozenset[str]  # e.g. {"6", "9"}, {"7"}, {"maj7"}
    bass_pc: int | None


@dataclass(frozen=True)
class ChordComparison:
    """Per-chord comparison between predicted and ground-truth chord."""

    index: int
    expected: str
    predicted: str
    confidence: float
    uncertain: bool
    root_match: bool
    quality_match: bool
    extension_match: bool
    bass_match: bool


@dataclass(frozen=True)
class EvaluationReport:
    """Aggregate accuracy and confidence calibration metrics."""

    total: int
    root_accuracy: float
    quality_accuracy: float
    extension_accuracy: float
    bass_accuracy: float
    mean_conf_root_right: float | None
    mean_conf_root_wrong: float | None
    mean_conf_quality_right: float | None
    mean_conf_quality_wrong: float | None
    comparisons: list[ChordComparison]


def parse_detailed_chord(symbol: str) -> ParsedChord:
    """Parse arbitrary chord symbols like 'Am6(add9)', 'E5/B', 'Gmaj7', 'Em', 'B', 'N'."""
    clean = symbol.strip()
    if not clean or clean.upper() in ("N", "NONE", "X"):
        return ParsedChord(clean, None, "none", frozenset(), None)

    parts = clean.split("/", 1)
    body = parts[0]
    bass_str = parts[1].strip() if len(parts) == 2 else None

    match = re.match(r"^([A-G][#b]?)(.*)$", body)
    if not match:
        return ParsedChord(clean, None, "none", frozenset(), None)

    root_str, rest = match.group(1), match.group(2)
    root_pc = PITCH_CLASS_TO_SEMITONE.get(root_str)
    bass_pc = PITCH_CLASS_TO_SEMITONE.get(bass_str) if bass_str else root_pc

    # Determine triad quality
    rest_lower = rest.lower()
    if rest_lower.startswith("dim") or "°" in rest_lower:
        quality = "dim"
    elif rest_lower.startswith("aug") or "+" in rest_lower:
        quality = "aug"
    elif "sus2" in rest_lower:
        quality = "sus2"
    elif "sus4" in rest_lower or rest_lower == "sus":
        quality = "sus4"
    elif rest_lower == "5":
        quality = "power"
    elif rest.startswith("m") and not rest_lower.startswith("maj"):
        quality = "minor"
    else:
        quality = "major"

    # Extract extensions (7, maj7, 6, 9, 11, 13)
    exts: set[str] = set()
    if "maj7" in rest_lower:
        exts.add("maj7")
    elif "7" in rest_lower:
        exts.add("7")
    if "6" in rest_lower:
        exts.add("6")
    if "9" in rest_lower:
        exts.add("9")
        # Dominant/minor 9th (not add9) implies 7th
        if "add9" not in rest_lower and "maj7" not in rest_lower and "6" not in rest_lower:
            exts.add("7")
    if "11" in rest_lower:
        exts.add("11")
    if "13" in rest_lower:
        exts.add("13")

    return ParsedChord(
        raw=clean,
        root_pc=root_pc,
        triad_quality=quality,
        extensions=frozenset(exts),
        bass_pc=bass_pc,
    )


def evaluate_progression(
    expected_chords: list[str],
    predicted_items: list[tuple[str, float, bool]],
) -> EvaluationReport:
    """Compare predicted (chord, confidence, uncertain) items against ground-truth chords."""
    n = min(len(expected_chords), len(predicted_items))
    comparisons: list[ChordComparison] = []

    for idx in range(n):
        exp_raw = expected_chords[idx]
        pred_raw, conf, unc = predicted_items[idx]
        exp = parse_detailed_chord(exp_raw)
        pred = parse_detailed_chord(pred_raw)

        root_match = exp.root_pc == pred.root_pc
        quality_match = root_match and (exp.triad_quality == pred.triad_quality)
        ext_match = quality_match and (exp.extensions == pred.extensions)
        bass_match = exp.bass_pc == pred.bass_pc

        comparisons.append(
            ChordComparison(
                index=idx + 1,
                expected=exp_raw,
                predicted=pred_raw,
                confidence=round(conf, 4),
                uncertain=unc,
                root_match=root_match,
                quality_match=quality_match,
                extension_match=ext_match,
                bass_match=bass_match,
            )
        )

    if n == 0:
        return EvaluationReport(0, 0.0, 0.0, 0.0, 0.0, None, None, None, None, [])

    def _mean(vals: list[float]) -> float | None:
        return round(sum(vals) / len(vals), 4) if vals else None

    return EvaluationReport(
        total=n,
        root_accuracy=round(sum(c.root_match for c in comparisons) / n, 4),
        quality_accuracy=round(sum(c.quality_match for c in comparisons) / n, 4),
        extension_accuracy=round(sum(c.extension_match for c in comparisons) / n, 4),
        bass_accuracy=round(sum(c.bass_match for c in comparisons) / n, 4),
        mean_conf_root_right=_mean([c.confidence for c in comparisons if c.root_match]),
        mean_conf_root_wrong=_mean([c.confidence for c in comparisons if not c.root_match]),
        mean_conf_quality_right=_mean([c.confidence for c in comparisons if c.quality_match]),
        mean_conf_quality_wrong=_mean([c.confidence for c in comparisons if not c.quality_match]),
        comparisons=comparisons,
    )

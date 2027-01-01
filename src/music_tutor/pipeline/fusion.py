"""Step 4: Fuse structure, bass notes, harmonic notes, and sub-bar chord candidates per bar."""

from __future__ import annotations

from collections import defaultdict
from statistics import median

import numpy as np

from music_tutor.models import (
    BarAnalysis,
    ChordCandidate,
    KeyEstimate,
    NoteEvent,
    SectionSegment,
    SongAnalysis,
    SubBarChord,
)
from music_tutor.pipeline.chords import (
    ChordDetectionResult,
    candidates_for_window,
    chroma_for_window,
)
from music_tutor.pipeline.key import disambiguate_relative_key, parse_key_string
from music_tutor.theory import (
    NEUTRAL_PITCH_CLASSES,
    PITCH_CLASS_TO_SEMITONE,
    pitch_class_table_for_key,
    respell_chord_symbol,
    respell_pitch_class,
    respell_pitch_name,
    spell_pitch_class,
)

QUALITY_INTERVALS: dict[str, tuple[int, ...]] = {
    "major": (0, 4, 7),
    "minor": (0, 3, 7),
    "dominant7": (0, 4, 7, 10),
    "major7": (0, 4, 7, 11),
    "minor7": (0, 3, 7, 10),
    "minor6": (0, 3, 7, 9),
    "minor9": (0, 3, 7, 10, 2),
    "diminished": (0, 3, 6),
    "augmented": (0, 4, 8),
    "sus4": (0, 5, 7),
    "sus2": (0, 2, 7),
}

# Extension intervals (semitones above root) that MUST have evidence to assign an extended chord
REQUIRED_EXTENSION_INTERVALS: dict[str, tuple[int, ...]] = {
    "dominant7": (10,),
    "major7": (11,),
    "minor7": (10,),
    "minor6": (9,),
    "minor9": (10, 2),
}

# Fallback base triad when an extended chord lacks evidence for its extension(s)
EXTENSION_BASE_TRIAD: dict[str, tuple[str, str]] = {
    "dominant7": ("", "major"),
    "major7": ("", "major"),
    "minor7": ("m", "minor"),
    "minor6": ("m", "minor"),
    "minor9": ("m", "minor"),
}

MIN_EXTENSION_CHROMA_RATIO = 0.25
UNCERTAINTY_THRESHOLD = 0.58
MIN_MARGIN_CONFIDENT = 0.06


def build_bar_boundaries(downbeats: list[float], duration: float) -> list[tuple[int, float, float]]:
    """Build 1-indexed (bar_number, start, end) tuples from downbeat timestamps."""
    clean = sorted(t for t in downbeats if 0.0 <= t < duration)
    if not clean:
        return [(1, 0.0, round(duration, 4))] if duration > 0 else []

    boundaries: list[tuple[int, float, float]] = []
    for idx, start_t in enumerate(clean):
        end_t = clean[idx + 1] if idx + 1 < len(clean) else duration
        if end_t - start_t < 0.05:
            continue
        boundaries.append((len(boundaries) + 1, round(start_t, 4), round(end_t, 4)))
    return boundaries


def _beats_in_window(beats: list[float], start: float, end: float) -> list[float]:
    """Return beat timestamps belonging to [start - tol, end - tol)."""
    tol = 0.04
    return [b for b in beats if (start - tol) <= b < (end - tol)]


def _subbar_windows(
    start: float,
    end: float,
    bar_beats: list[float],
    min_slot_duration: float = 0.45,
) -> list[tuple[float, float]]:
    """Split a bar into half-bar windows aligned to beats (so 2 chords per bar don't blend)."""
    bar_dur = end - start
    if bar_dur < min_slot_duration * 2:
        return [(start, end)]

    # Use beat-aligned midpoint when we have >= 4 beats (e.g. beat 3 in 4/4)
    if len(bar_beats) >= 4:
        mid = bar_beats[len(bar_beats) // 2]
        if (mid - start) >= min_slot_duration and (end - mid) >= min_slot_duration:
            return [(round(start, 4), round(mid, 4)), (round(mid, 4), round(end, 4))]

    # Fallback: geometric midpoint for long bars without beat markers
    mid = 0.5 * (start + end)
    return [(round(start, 4), round(mid, 4)), (round(mid, 4), round(end, 4))]


def _section_for_bar(start: float, end: float, sections: list[SectionSegment]) -> str:
    """Return the section label with the largest temporal overlap with [start, end]."""
    if not sections:
        return "unknown"

    best_label = "unknown"
    best_overlap = 0.0
    for seg in sections:
        overlap = max(0.0, min(end, seg.end) - max(start, seg.start))
        if overlap > best_overlap:
            best_overlap = overlap
            best_label = seg.label
    return best_label


def _events_in_bar(events: list[NoteEvent], start: float, end: float) -> list[NoteEvent]:
    """Return note events overlapping [start, end] with non-trivial overlap (>= 30 ms)."""
    matched: list[NoteEvent] = []
    for ev in events:
        overlap = min(end, ev.end) - max(start, ev.start)
        if overlap >= 0.03:
            matched.append(ev)
    return matched


def _respell_events(events: list[NoteEvent], table: tuple[str, ...]) -> list[NoteEvent]:
    """Respell NoteEvents using the key-appropriate enharmonic table (immutably)."""
    return [
        ev.model_copy(
            update={
                "pitch_class": respell_pitch_class(ev.pitch_class, table),
                "pitch_name": respell_pitch_name(ev.pitch_name, table),
            }
        )
        for ev in events
    ]


def _ranked_pitch_classes(events: list[NoteEvent], start: float, end: float) -> list[str]:
    """Rank pitch classes in a window by overlap duration * amplitude (descending)."""
    weights: dict[str, float] = defaultdict(float)
    for ev in events:
        overlap = max(0.0, min(end, ev.end) - max(start, ev.start))
        weights[ev.pitch_class] += overlap * max(0.1, ev.amplitude)
    ranked = sorted(weights.items(), key=lambda item: item[1], reverse=True)
    return [pc for pc, _ in ranked]


def _chord_pitch_class_set(root: str, quality: str) -> set[int]:
    root_pc = PITCH_CLASS_TO_SEMITONE.get(root)
    intervals = QUALITY_INTERVALS.get(quality)
    if root_pc is None or intervals is None:
        return set()
    return {(root_pc + interval) % 12 for interval in intervals}


def _note_agreement_score(
    candidate: ChordCandidate,
    bass_pcs: list[str],
    other_pcs: list[str],
) -> float | None:
    """Compute [0, 1] agreement between a chord candidate and detected notes, or None if no notes."""
    chord_tones = _chord_pitch_class_set(candidate.root, candidate.quality)
    if not chord_tones:
        return None

    has_bass = bool(bass_pcs)
    has_other = bool(other_pcs)
    if not has_bass and not has_other:
        return None

    root_semitone = PITCH_CLASS_TO_SEMITONE.get(candidate.root)
    score_parts: list[tuple[float, float]] = []

    if has_bass:
        dominant_bass = PITCH_CLASS_TO_SEMITONE.get(bass_pcs[0])
        if dominant_bass is not None:
            if dominant_bass == root_semitone:
                bass_fit = 1.0
            elif dominant_bass in chord_tones:
                bass_fit = 0.78  # Valid chord inversion
            else:
                bass_fit = 0.2
            score_parts.append((bass_fit, 0.45))

    if has_other:
        other_semitones = [
            PITCH_CLASS_TO_SEMITONE[pc]
            for pc in other_pcs[:6]
            if pc in PITCH_CLASS_TO_SEMITONE
        ]
        if other_semitones:
            in_chord = sum(1 for s in other_semitones if s in chord_tones)
            precision = in_chord / len(other_semitones)
            covered = len(set(other_semitones) & chord_tones) / len(chord_tones)
            other_fit = 0.45 * precision + 0.55 * covered
            score_parts.append((other_fit, 0.55))

    if not score_parts:
        return None

    total_w = sum(w for _, w in score_parts)
    return sum(val * w for val, w in score_parts) / total_w


def _resolve_sus_by_bass(
    candidate: ChordCandidate,
    bass_pcs: list[str],
    table: tuple[str, ...],
) -> ChordCandidate:
    """Resolve enharmonically identical sus2/sus4 chords using the window's dominant bass note.

    Xsus2 = {X, X+2, X+7} == (X+7)sus4 (e.g. Asus2 with bass E -> Esus4).
    Ysus4 = {Y, Y+5, Y+7} == (Y+5)sus2 (e.g. Esus4 with bass A -> Asus2).
    """
    if not bass_pcs or candidate.quality not in ("sus2", "sus4"):
        return candidate

    root_semi = PITCH_CLASS_TO_SEMITONE.get(candidate.root)
    bass_semi = PITCH_CLASS_TO_SEMITONE.get(bass_pcs[0])
    if root_semi is None or bass_semi is None or bass_semi == root_semi:
        return candidate

    if candidate.quality == "sus2" and bass_semi == (root_semi + 7) % 12:
        new_root = spell_pitch_class(bass_semi, table)
        return ChordCandidate(
            chord=f"{new_root}sus4",
            root=new_root,
            quality="sus4",
            score=candidate.score,
        )

    if candidate.quality == "sus4" and bass_semi == (root_semi + 5) % 12:
        new_root = spell_pitch_class(bass_semi, table)
        return ChordCandidate(
            chord=f"{new_root}sus2",
            root=new_root,
            quality="sus2",
            score=candidate.score,
        )

    return candidate


def _maybe_annotate_slash_chord(
    candidate: ChordCandidate,
    bass_pcs: list[str],
    table: tuple[str, ...],
) -> str:
    """Append '/<bass>' when the dominant bass note is a non-root chord tone (inversion)."""
    chord_spelled = respell_chord_symbol(candidate.chord, table)
    if not bass_pcs or candidate.root == "N":
        return chord_spelled
    dominant_bass = respell_pitch_class(bass_pcs[0], table)
    root_semi = PITCH_CLASS_TO_SEMITONE.get(candidate.root)
    bass_semi = PITCH_CLASS_TO_SEMITONE.get(dominant_bass)
    if root_semi is None or bass_semi is None or bass_semi == root_semi:
        return chord_spelled

    chord_tones = _chord_pitch_class_set(candidate.root, candidate.quality)
    if bass_semi in chord_tones:
        return f"{chord_spelled}/{dominant_bass}"
    return chord_spelled


def _has_extension_evidence(
    candidate: ChordCandidate,
    detected_notes: list[str],
    window_chroma: np.ndarray | None = None,
) -> bool:
    """Return True if an extended chord's required extension pitch class(es) have real evidence.

    Rules:
    - Triads / non-extended chords always pass.
    - When transcribed notes exist in the window, every required extension pitch class
      (e.g. B for Cmaj7, A# for Bmaj7, F for G7, G+B for Am9) MUST be present in detected_notes.
    - When window_chroma is also available, every required extension bin must carry at least
      MIN_EXTENSION_CHROMA_RATIO of the window's peak chroma energy.
    """
    required_intervals = REQUIRED_EXTENSION_INTERVALS.get(candidate.quality)
    if not required_intervals:
        return True

    root_semi = PITCH_CLASS_TO_SEMITONE.get(candidate.root)
    if root_semi is None:
        return False

    required_pcs = [(root_semi + iv) % 12 for iv in required_intervals]

    if detected_notes:
        detected_semis = {
            PITCH_CLASS_TO_SEMITONE[pc]
            for pc in detected_notes
            if pc in PITCH_CLASS_TO_SEMITONE
        }
        if not all(pc in detected_semis for pc in required_pcs):
            return False

    if window_chroma is not None and window_chroma.size == 12:
        peak = float(np.max(window_chroma))
        if peak > 1e-6:
            if not all(float(window_chroma[pc]) / peak >= MIN_EXTENSION_CHROMA_RATIO for pc in required_pcs):
                return False

    return True


def _downgrade_to_base_triad(candidate: ChordCandidate) -> ChordCandidate:
    """Convert an unsupported extended chord candidate (e.g. Cmaj7) into its base triad (C)."""
    base = EXTENSION_BASE_TRIAD.get(candidate.quality)
    if base is None:
        return candidate
    suffix, base_quality = base
    return ChordCandidate(
        chord=f"{candidate.root}{suffix}",
        root=candidate.root,
        quality=base_quality,
        score=candidate.score,
    )


def _fuse_window(
    start: float,
    end: float,
    bass_events: list[NoteEvent],
    other_events: list[NoteEvent],
    raw_candidates: list[ChordCandidate],
    table: tuple[str, ...] = NEUTRAL_PITCH_CLASSES,
    top_k: int = 3,
    uncertainty_threshold: float = UNCERTAINTY_THRESHOLD,
    window_chroma: np.ndarray | None = None,
) -> SubBarChord:
    """Fuse chord candidates and detected notes over a single [start, end] time window."""
    win_bass = _events_in_bar(bass_events, start, end)
    win_other = _events_in_bar(other_events, start, end)

    bass_pcs = [respell_pitch_class(pc, table) for pc in _ranked_pitch_classes(win_bass, start, end)]
    other_pcs = [respell_pitch_class(pc, table) for pc in _ranked_pitch_classes(win_other, start, end)]

    combined_notes: list[str] = []
    for pc in [*bass_pcs, *other_pcs]:
        if pc not in combined_notes:
            combined_notes.append(pc)

    if not raw_candidates:
        return SubBarChord(
            start=start,
            end=end,
            chord="N",
            chord_candidates=[],
            bass_notes=bass_pcs,
            detected_notes=combined_notes,
            confidence=0.0,
            uncertain=True,
        )

    # Gate unsupported extensions: never assign 7th/6th/9th without evidence for those notes
    validated_candidates: list[ChordCandidate] = []
    seen_labels: set[str] = set()
    for cand in raw_candidates:
        if _has_extension_evidence(cand, combined_notes, window_chroma=window_chroma):
            chosen = cand
        else:
            chosen = _downgrade_to_base_triad(cand)
        if chosen.chord not in seen_labels:
            seen_labels.add(chosen.chord)
            validated_candidates.append(chosen)

    rescored: list[tuple[float, float | None, ChordCandidate]] = []
    for cand in validated_candidates:
        agreement = _note_agreement_score(cand, bass_pcs, other_pcs)
        if agreement is None:
            fused_score = cand.score
        else:
            fused_score = 0.65 * cand.score + 0.35 * agreement
        rescored.append((fused_score, agreement, cand))

    rescored.sort(key=lambda item: item[0], reverse=True)
    top_items = rescored[:top_k]

    fused_candidates = [
        ChordCandidate(
            chord=respell_chord_symbol(cand.chord, table),
            root=respell_pitch_class(cand.root, table),
            quality=cand.quality,
            score=round(float(max(0.0, min(1.0, fused_score))), 4),
        )
        for fused_score, _, cand in top_items
    ]

    best_score, best_agreement, best_cand = top_items[0]
    second_score = top_items[1][0] if len(top_items) > 1 else 0.0
    margin = max(0.0, best_score - second_score)

    def _triad_family(quality: str) -> str:
        if quality in ("major", "dominant7", "major7"):
            return "major"
        if quality in ("minor", "minor7", "minor6", "minor9"):
            return "minor"
        return quality

    best_family = _triad_family(best_cand.quality)
    diff_family_scores = [
        s for s, _, c in rescored[1:]
        if c.root != best_cand.root or _triad_family(c.quality) != best_family
    ]
    family_margin = max(0.0, best_score - diff_family_scores[0]) if diff_family_scores else margin

    # Also measure margin against best candidate with a different root
    diff_root_scores = [s for s, _, c in rescored[1:] if c.root != best_cand.root]
    root_margin = max(0.0, best_score - diff_root_scores[0]) if diff_root_scores else margin

    # Calibrated confidence:
    # - best_score reflects acoustic cosine fit + note agreement
    # - family_margin penalizes ties across different roots or triad qualities (e.g. Asus2 vs Am)
    # - root_margin rewards clear root separation
    family_margin_factor = min(1.0, family_margin / 0.14)
    root_margin_factor = min(1.0, root_margin / 0.20)
    agree_val = best_agreement if best_agreement is not None else best_score

    confidence = (
        0.50 * best_score
        + 0.20 * agree_val
        + 0.15 * family_margin_factor
        + 0.15 * root_margin_factor
    )
    confidence = round(float(max(0.0, min(1.0, confidence))), 4)

    # Sus2/sus4 omit the 3rd and are frequently confused with add9/m9/m6 voicings;
    # reduce confidence when a 3rd/6th/7th is detected or a major/minor triad is close.
    if best_cand.quality in ("sus2", "sus4"):
        root_semi = PITCH_CLASS_TO_SEMITONE.get(best_cand.root)
        detected_semis = {
            PITCH_CLASS_TO_SEMITONE[pc]
            for pc in combined_notes
            if pc in PITCH_CLASS_TO_SEMITONE
        }
        has_third_or_color = root_semi is not None and any(
            (root_semi + iv) % 12 in detected_semis for iv in (3, 4, 9, 10, 11)
        )
        if has_third_or_color or family_margin < 0.10:
            confidence = round(max(0.0, confidence - 0.14), 4)

    uncertain = (
        best_cand.chord == "N"
        or confidence < uncertainty_threshold
        or family_margin < MIN_MARGIN_CONFIDENT
    )

    resolved_best = _resolve_sus_by_bass(best_cand, bass_pcs, table)
    selected_chord = _maybe_annotate_slash_chord(resolved_best, bass_pcs, table)

    return SubBarChord(
        start=start,
        end=end,
        chord=selected_chord,
        chord_candidates=fused_candidates,
        bass_notes=bass_pcs,
        detected_notes=combined_notes,
        confidence=confidence,
        uncertain=uncertain,
    )


def merge_consecutive_chords(slots: list[SubBarChord]) -> list[SubBarChord]:
    """Merge adjacent sub-bar chord slots that share the same chord symbol."""
    if not slots:
        return []

    merged: list[SubBarChord] = [slots[0]]
    for slot in slots[1:]:
        prev = merged[-1]
        if slot.chord == prev.chord:
            dur_prev = max(0.01, prev.end - prev.start)
            dur_curr = max(0.01, slot.end - slot.start)
            total_dur = dur_prev + dur_curr

            bass_merged = list(dict.fromkeys([*prev.bass_notes, *slot.bass_notes]))
            notes_merged = list(dict.fromkeys([*prev.detected_notes, *slot.detected_notes]))
            conf_merged = round(
                (prev.confidence * dur_prev + slot.confidence * dur_curr) / total_dur,
                4,
            )
            merged[-1] = SubBarChord(
                start=prev.start,
                end=slot.end,
                chord=prev.chord,
                chord_candidates=prev.chord_candidates,
                bass_notes=bass_merged,
                detected_notes=notes_merged,
                confidence=conf_merged,
                uncertain=prev.uncertain and slot.uncertain,
            )
        else:
            merged.append(slot)
    return merged


def fuse_bar(
    bar_number: int,
    start: float,
    end: float,
    section: str,
    bass_events: list[NoteEvent],
    other_events: list[NoteEvent],
    raw_candidates: list[ChordCandidate],
    top_k: int = 3,
    uncertainty_threshold: float = UNCERTAINTY_THRESHOLD,
    beats_in_bar: int = 4,
    local_bpm: float | None = None,
    pitch_table: tuple[str, ...] = NEUTRAL_PITCH_CLASSES,
    sub_chords: list[SubBarChord] | None = None,
) -> BarAnalysis:
    """Fuse bass notes, harmonic notes, and chord candidates into a single BarAnalysis."""
    bar_bass = _respell_events(_events_in_bar(bass_events, start, end), pitch_table)
    bar_other = _respell_events(_events_in_bar(other_events, start, end), pitch_table)

    bass_pcs = _ranked_pitch_classes(bar_bass, start, end)
    other_pcs = _ranked_pitch_classes(bar_other, start, end)

    combined_notes: list[str] = []
    for pc in [*bass_pcs, *other_pcs]:
        if pc not in combined_notes:
            combined_notes.append(pc)

    bar_dur = max(0.05, end - start)
    computed_bpm = (
        round(local_bpm, 1)
        if local_bpm is not None and local_bpm > 0
        else round(60.0 * max(1, beats_in_bar) / bar_dur, 1)
    )

    if sub_chords is None:
        single = _fuse_window(
            start=start,
            end=end,
            bass_events=bar_bass,
            other_events=bar_other,
            raw_candidates=raw_candidates,
            table=pitch_table,
            top_k=top_k,
            uncertainty_threshold=uncertainty_threshold,
        )
        chords = [single]
    else:
        chords = merge_consecutive_chords(sub_chords)

    if not chords:
        return BarAnalysis(
            bar=bar_number,
            start=start,
            end=end,
            beats_in_bar=max(1, beats_in_bar),
            local_bpm=computed_bpm,
            section=section,
            bass_notes=bass_pcs,
            bass_events=bar_bass,
            detected_notes=combined_notes,
            note_events=bar_other,
            chords=[],
            chord_candidates=[],
            selected_chord="N",
            confidence=0.0,
            uncertain=True,
        )

    selected_chord = " | ".join(c.chord for c in chords)
    # Bar confidence is weighted average of its sub-bar chords (min if any sub-chord is uncertain)
    total_dur = sum(max(0.01, c.end - c.start) for c in chords)
    bar_conf = round(
        sum(c.confidence * max(0.01, c.end - c.start) for c in chords) / total_dur,
        4,
    )
    bar_uncertain = any(c.uncertain for c in chords)
    bar_candidates = chords[0].chord_candidates

    return BarAnalysis(
        bar=bar_number,
        start=start,
        end=end,
        beats_in_bar=max(1, beats_in_bar),
        local_bpm=computed_bpm,
        section=section,
        bass_notes=bass_pcs,
        bass_events=bar_bass,
        detected_notes=combined_notes,
        note_events=bar_other,
        chords=chords,
        chord_candidates=bar_candidates,
        selected_chord=selected_chord,
        confidence=bar_conf,
        uncertain=bar_uncertain,
    )


def fuse_song_analysis(
    song_id: str,
    filename: str,
    duration: float,
    bpm: float,
    beats: list[float],
    downbeats: list[float],
    key: KeyEstimate,
    sections: list[SectionSegment],
    bass_events: list[NoteEvent],
    other_events: list[NoteEvent],
    chord_result: ChordDetectionResult,
    metadata: dict[str, object] | None = None,
    override_key: str | None = None,
) -> SongAnalysis:
    """Fuse all pipeline outputs into a complete bar-level SongAnalysis."""
    effective_key = parse_key_string(override_key) if override_key else key
    pitch_table = pitch_class_table_for_key(effective_key.tonic, effective_key.mode)
    spelled_bass = _respell_events(bass_events, pitch_table)
    spelled_other = _respell_events(other_events, pitch_table)

    boundaries = build_bar_boundaries(downbeats, duration)
    bars: list[BarAnalysis] = []

    for bar_num, start, end in boundaries:
        section = _section_for_bar(start, end, sections)
        bar_beats = _beats_in_window(beats, start, end)
        beats_count = len(bar_beats) if len(bar_beats) > 0 else 4
        bar_dur = max(0.05, end - start)
        local_bpm = round(60.0 * beats_count / bar_dur, 1)

        # Sub-bar chord detection (half-bar aligned to beats) + merge consecutive identical chords
        sub_windows = _subbar_windows(start, end, bar_beats)
        sub_slots: list[SubBarChord] = []
        for w_start, w_end in sub_windows:
            raw_cands = candidates_for_window(chord_result, w_start, w_end, top_k=6)
            win_chroma = chroma_for_window(chord_result, w_start, w_end)
            sub_slots.append(
                _fuse_window(
                    start=w_start,
                    end=w_end,
                    bass_events=spelled_bass,
                    other_events=spelled_other,
                    raw_candidates=raw_cands,
                    table=pitch_table,
                    window_chroma=win_chroma,
                )
            )

        merged_slots = merge_consecutive_chords(sub_slots)
        bar = fuse_bar(
            bar_number=bar_num,
            start=start,
            end=end,
            section=section,
            bass_events=spelled_bass,
            other_events=spelled_other,
            raw_candidates=[],
            beats_in_bar=beats_count,
            local_bpm=local_bpm,
            pitch_table=pitch_table,
            sub_chords=merged_slots,
        )
        bars.append(bar)

    # Reconcile global BPM with actual beat grid so half-time / tempo changes are transparent
    meta = dict(metadata or {})
    meta["allin1_bpm"] = round(bpm, 2)
    meta["enharmonic_preference"] = "sharps" if "D#" in pitch_table else "flats"

    effective_bpm = bpm
    if len(beats) >= 2:
        diffs = [beats[i + 1] - beats[i] for i in range(len(beats) - 1) if beats[i + 1] > beats[i]]
        if diffs:
            beat_bpms = [60.0 / d for d in diffs if d > 0.1]
            if beat_bpms:
                med_bpm = round(float(median(beat_bpms)), 1)
                valid_bar_bpms = sorted(b.local_bpm for b in bars if 30.0 <= b.local_bpm <= 300.0)
                if valid_bar_bpms:
                    p5 = valid_bar_bpms[int(0.05 * (len(valid_bar_bpms) - 1))]
                    p95 = valid_bar_bpms[int(0.95 * (len(valid_bar_bpms) - 1))]
                    low_bpm, high_bpm = round(p5, 1), round(p95, 1)
                else:
                    low_bpm, high_bpm = med_bpm, med_bpm
                meta["bpm_median_from_beats"] = med_bpm
                meta["bpm_range"] = [low_bpm, high_bpm]
                # If allin1 global BPM disagrees with the median beat grid by >15%, use median
                if abs(bpm - med_bpm) / max(1.0, med_bpm) > 0.15:
                    effective_bpm = med_bpm

    # Tie-break relative major/minor using section starts/ends, phrases, and chord durations
    final_key = effective_key if effective_key.user_override else disambiguate_relative_key(effective_key, bars)

    # Populate functional Roman numerals relative to the final resolved key
    from music_tutor.theory import chord_to_roman_numeral

    enriched_bars: list[BarAnalysis] = []
    for bar in bars:
        enriched_sub = [
            sc.model_copy(
                update={
                    "roman_numeral": chord_to_roman_numeral(
                        sc.chord, final_key.tonic, final_key.mode
                    )
                }
            )
            for sc in bar.chords
        ]
        bar_chord = bar.user_chord or bar.selected_chord
        enriched_bars.append(
            bar.model_copy(
                update={
                    "chords": enriched_sub,
                    "roman_numeral": chord_to_roman_numeral(
                        bar_chord, final_key.tonic, final_key.mode
                    ),
                }
            )
        )

    return SongAnalysis(
        song_id=song_id,
        filename=filename,
        duration=round(duration, 4),
        bpm=round(effective_bpm, 2),
        beats=[round(b, 4) for b in beats],
        downbeats=[round(d, 4) for d in downbeats],
        key=final_key,
        sections=sections,
        bars=enriched_bars,
        metadata=meta,
    )

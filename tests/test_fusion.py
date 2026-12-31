"""Tests for bar-level harmonic fusion using synthetic audio of known chords."""

from __future__ import annotations

from pathlib import Path

import pytest

from music_tutor.evaluation import evaluate_progression, parse_detailed_chord
from music_tutor.models import ChordCandidate, KeyEstimate, NoteEvent, SectionSegment
from music_tutor.pipeline.chords import (
    detect_chords_cqt,
    parse_chord_symbol,
)
from music_tutor.pipeline.fusion import (
    build_bar_boundaries,
    fuse_bar,
    fuse_song_analysis,
)
from music_tutor.pipeline.key import (
    disambiguate_relative_key,
    estimate_key,
    parse_key_string,
)
from music_tutor.pipeline.notes import transcribe_notes
from music_tutor.theory import pitch_class_table_for_key, respell_pitch_class
from tests.synth import synthesize_progression_wav

PITCH_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]


def _midi_events_for_bars(
    bars_midi: list[tuple[list[int], list[int]]],
    bar_duration: float = 2.0,
) -> tuple[list[NoteEvent], list[NoteEvent]]:
    """Create ground-truth NoteEvents matching the synthesized progression."""
    bass_events: list[NoteEvent] = []
    other_events: list[NoteEvent] = []
    for idx, (bass_midis, chord_midis) in enumerate(bars_midi):
        start = idx * bar_duration
        end = (idx + 1) * bar_duration
        for midi in bass_midis:
            pc = PITCH_NAMES[midi % 12]
            octave = (midi // 12) - 1
            bass_events.append(
                NoteEvent(
                    pitch_midi=midi,
                    pitch_name=f"{pc}{octave}",
                    pitch_class=pc,
                    start=start,
                    end=end,
                    duration=bar_duration,
                    amplitude=0.85,
                    source="bass",
                )
            )
        for midi in chord_midis:
            pc = PITCH_NAMES[midi % 12]
            octave = (midi // 12) - 1
            other_events.append(
                NoteEvent(
                    pitch_midi=midi,
                    pitch_name=f"{pc}{octave}",
                    pitch_class=pc,
                    start=start,
                    end=end,
                    duration=bar_duration,
                    amplitude=0.75,
                    source="other",
                )
            )
    return bass_events, other_events


def test_fusion_pop_progression_c_g_am_f(tmp_path: Path) -> None:
    """I - V - vi - IV in C major: C, G, Am, F should be accurately detected and fused."""
    bars_midi = [
        ([36], [60, 64, 67]),  # Bar 1: C (C2 bass + C4 E4 G4)
        ([43], [59, 62, 67]),  # Bar 2: G (G2 bass + B3 D4 G4)
        ([45], [60, 64, 69]),  # Bar 3: Am (A2 bass + C4 E4 A4)
        ([41], [60, 65, 69]),  # Bar 4: F (F2 bass + C4 F4 A4)
    ]
    wav_path, downbeats = synthesize_progression_wav(
        tmp_path / "pop_c_g_am_f.wav",
        bars_midi,
        bar_duration=2.0,
    )

    chord_result = detect_chords_cqt(wav_path)
    key_est = estimate_key(wav_path)
    bass_events, other_events = _midi_events_for_bars(bars_midi, bar_duration=2.0)

    sections = [
        SectionSegment(label="verse", start=0.0, end=4.0),
        SectionSegment(label="chorus", start=4.0, end=8.0),
    ]

    analysis = fuse_song_analysis(
        song_id="test-pop",
        filename=wav_path.name,
        duration=8.0,
        bpm=120.0,
        beats=[i * 0.5 for i in range(16)],
        downbeats=downbeats,
        key=key_est,
        sections=sections,
        bass_events=bass_events,
        other_events=other_events,
        chord_result=chord_result,
    )

    assert analysis.key.key == "C major"
    assert len(analysis.bars) == 4

    expected_chords = ["C", "G", "Am", "F"]
    expected_bass = ["C", "G", "A", "F"]
    expected_sections = ["verse", "verse", "chorus", "chorus"]

    for bar, exp_chord, exp_b, exp_sec in zip(
        analysis.bars, expected_chords, expected_bass, expected_sections, strict=True
    ):
        assert bar.selected_chord == exp_chord, f"Bar {bar.bar} got {bar.selected_chord}"
        assert bar.bass_notes[0] == exp_b
        assert bar.section == exp_sec
        assert bar.confidence >= 0.55
        assert bar.uncertain is False
        assert len(bar.chord_candidates) >= 1


def test_fusion_jazz_ii_v_i_seventh_chords(tmp_path: Path) -> None:
    """ii7 - V7 - Imaj7 in C major: Dm7, G7, Cmaj7."""
    bars_midi = [
        ([38], [62, 65, 69, 72]),  # Dm7: D2 + D4 F4 A4 C5
        ([43], [59, 62, 65, 67]),  # G7:  G2 + B3 D4 F4 G4
        ([36], [60, 64, 67, 71]),  # Cmaj7: C2 + C4 E4 G4 B4
    ]
    wav_path, downbeats = synthesize_progression_wav(
        tmp_path / "ii_v_i.wav",
        bars_midi,
        bar_duration=2.0,
    )

    chord_result = detect_chords_cqt(wav_path)
    key_est = estimate_key(wav_path)
    bass_events, other_events = _midi_events_for_bars(bars_midi, bar_duration=2.0)

    analysis = fuse_song_analysis(
        song_id="test-jazz",
        filename=wav_path.name,
        duration=6.0,
        bpm=120.0,
        beats=[i * 0.5 for i in range(12)],
        downbeats=downbeats,
        key=key_est,
        sections=[SectionSegment(label="verse", start=0.0, end=6.0)],
        bass_events=bass_events,
        other_events=other_events,
        chord_result=chord_result,
    )

    assert len(analysis.bars) == 3
    # Top chord or candidate should identify the root and quality family
    assert analysis.bars[0].selected_chord in ("Dm7", "Dm")
    assert analysis.bars[1].selected_chord in ("G7", "G")
    assert analysis.bars[2].selected_chord in ("Cmaj7", "C")
    assert "C" in analysis.bars[0].detected_notes
    assert "F" in analysis.bars[1].detected_notes
    assert "B" in analysis.bars[2].detected_notes


def test_fusion_slash_chord_inversion(tmp_path: Path) -> None:
    """C major triad with E in the bass should be annotated as C/E."""
    bars_midi = [
        ([40], [60, 64, 67]),  # E2 bass + C4 E4 G4
    ]
    wav_path, downbeats = synthesize_progression_wav(
        tmp_path / "c_over_e.wav",
        bars_midi,
        bar_duration=2.0,
    )

    chord_result = detect_chords_cqt(wav_path)
    key_est = estimate_key(wav_path)
    bass_events, other_events = _midi_events_for_bars(bars_midi, bar_duration=2.0)

    analysis = fuse_song_analysis(
        song_id="test-inv",
        filename=wav_path.name,
        duration=2.0,
        bpm=120.0,
        beats=[0.0, 0.5, 1.0, 1.5],
        downbeats=downbeats,
        key=key_est,
        sections=[SectionSegment(label="intro", start=0.0, end=2.0)],
        bass_events=bass_events,
        other_events=other_events,
        chord_result=chord_result,
    )

    bar = analysis.bars[0]
    assert bar.bass_notes == ["E"]
    assert bar.selected_chord == "C/E"


def test_fusion_flags_uncertain_on_ambiguous_cluster(tmp_path: Path) -> None:
    """A chromatic cluster with conflicting candidates should be flagged uncertain."""
    bars_midi = [
        ([37], [60, 61, 66, 67]),  # C# bass + C, C#, F#, G chromatic cluster
    ]
    wav_path, downbeats = synthesize_progression_wav(
        tmp_path / "ambiguous.wav",
        bars_midi,
        bar_duration=2.0,
    )

    chord_result = detect_chords_cqt(wav_path)
    key_est = estimate_key(wav_path)
    bass_events, other_events = _midi_events_for_bars(bars_midi, bar_duration=2.0)

    analysis = fuse_song_analysis(
        song_id="test-ambig",
        filename=wav_path.name,
        duration=2.0,
        bpm=120.0,
        beats=[0.0, 0.5, 1.0, 1.5],
        downbeats=downbeats,
        key=key_est,
        sections=[SectionSegment(label="bridge", start=0.0, end=2.0)],
        bass_events=bass_events,
        other_events=other_events,
        chord_result=chord_result,
    )

    bar = analysis.bars[0]
    assert bar.uncertain is True


def test_fusion_never_fabricates_notes_when_none_detected() -> None:
    """When no note events exist, bass_notes and detected_notes must remain empty."""
    bar = fuse_bar(
        bar_number=1,
        start=0.0,
        end=2.0,
        section="intro",
        bass_events=[],
        other_events=[],
        raw_candidates=[
            ChordCandidate(chord="C", root="C", quality="major", score=0.72),
            ChordCandidate(chord="Am", root="A", quality="minor", score=0.20),
        ],
    )
    assert bar.bass_notes == []
    assert bar.detected_notes == []
    assert bar.selected_chord == "C"


def test_build_bar_boundaries_handles_empty_downbeats() -> None:
    assert build_bar_boundaries([], duration=4.0) == [(1, 0.0, 4.0)]
    assert build_bar_boundaries([2.0, 0.0], duration=4.0) == [(1, 0.0, 2.0), (2, 2.0, 4.0)]


@pytest.mark.parametrize(
    ("symbol", "expected"),
    [
        ("C", ("C", "major")),
        ("Am", ("A", "minor")),
        ("F#m7", ("F#", "minor7")),
        ("Bb7", ("Bb", "dominant7")),
        ("A:min", ("A", "minor")),
        ("G:7", ("G", "dominant7")),
        ("N", ("N", "none")),
    ],
)
def test_parse_chord_symbol(symbol: str, expected: tuple[str, str]) -> None:
    assert parse_chord_symbol(symbol) == expected


def test_basic_pitch_onnx_transcribes_synthetic_chords_and_fuses(tmp_path: Path) -> None:
    """End-to-end Step 3+4 test: Basic Pitch ONNX + CQT chords + librosa key + bar fusion."""
    bass_bars = [([36], []), ([43], []), ([45], []), ([41], [])]
    other_bars = [([], [60, 64, 67]), ([], [59, 62, 67]), ([], [60, 64, 69]), ([], [60, 65, 69])]
    mix_bars = [
        ([36], [60, 64, 67]),
        ([43], [59, 62, 67]),
        ([45], [60, 64, 69]),
        ([41], [60, 65, 69]),
    ]

    bass_wav, downbeats = synthesize_progression_wav(tmp_path / "bass.wav", bass_bars, bar_duration=2.0)
    other_wav, _ = synthesize_progression_wav(tmp_path / "other.wav", other_bars, bar_duration=2.0)
    mix_wav, _ = synthesize_progression_wav(tmp_path / "mix.wav", mix_bars, bar_duration=2.0)

    bass_events = transcribe_notes(bass_wav, source="bass")
    other_events = transcribe_notes(other_wav, source="other")
    chord_result = detect_chords_cqt(mix_wav)
    key_est = estimate_key(mix_wav)

    assert len(bass_events) >= 4
    assert len(other_events) >= 8

    analysis = fuse_song_analysis(
        song_id="test-bp-e2e",
        filename="mix.wav",
        duration=8.0,
        bpm=120.0,
        beats=[i * 0.5 for i in range(16)],
        downbeats=downbeats,
        key=key_est,
        sections=[SectionSegment(label="chorus", start=0.0, end=8.0)],
        bass_events=bass_events,
        other_events=other_events,
        chord_result=chord_result,
    )

    assert [bar.selected_chord for bar in analysis.bars] == ["C", "G", "Am", "F"]
    assert analysis.key.key == "C major"
    for bar in analysis.bars:
        assert len(bar.detected_notes) > 0
        assert len(bar.bass_notes) > 0


def test_subbar_detection_separates_two_chords_in_one_bar_and_spells_d_sharp(tmp_path: Path) -> None:
    """In E minor: Bar 1 holds Em (merged), Bar 2 plays Gmaj7 then B (split + D# spelling)."""
    # 4 half-bar slots of 1.5s each (bar = 3.0s at 80 BPM, 4 beats of 0.75s)
    slots_midi = [
        ([40], [64, 67, 71]),        # Bar 1, 1st half: Em
        ([40], [64, 67, 71]),        # Bar 1, 2nd half: Em -> should merge to single Em
        ([43], [59, 62, 66, 67]),    # Bar 2, 1st half: Gmaj7
        ([47], [59, 63, 66]),        # Bar 2, 2nd half: B (with D# = MIDI 63)
    ]
    wav_path, _ = synthesize_progression_wav(
        tmp_path / "em_gmaj7_b.wav",
        slots_midi,
        bar_duration=1.5,
    )
    chord_result = detect_chords_cqt(wav_path)
    bass_events, other_events = _midi_events_for_bars(slots_midi, bar_duration=1.5)

    beats = [round(i * 0.75, 4) for i in range(8)]
    downbeats = [0.0, 3.0]
    key_est = KeyEstimate(
        key="E minor",
        tonic="E",
        mode="minor",
        confidence=0.8,
        relative_key="G major",
    )

    analysis = fuse_song_analysis(
        song_id="test-subbar",
        filename=wav_path.name,
        duration=6.0,
        bpm=160.0,  # Intentionally double-time to verify reconciliation with 80 BPM beat grid
        beats=beats,
        downbeats=downbeats,
        key=key_est,
        sections=[SectionSegment(label="intro", start=0.0, end=6.0)],
        bass_events=bass_events,
        other_events=other_events,
        chord_result=chord_result,
    )

    assert len(analysis.bars) == 2
    assert analysis.bpm == pytest.approx(80.0, abs=1.0)
    assert analysis.bars[0].local_bpm == pytest.approx(80.0, abs=1.0)
    assert analysis.bars[0].selected_chord == "Em"
    assert len(analysis.bars[0].chords) == 1

    # Bar 2 must separate Gmaj7 and B without mashing them together
    assert len(analysis.bars[1].chords) == 2
    assert analysis.bars[1].chords[0].chord in ("Gmaj7", "G")
    assert analysis.bars[1].chords[1].chord == "B"
    # Key-aware spelling in E minor: D# (NOT Eb)
    assert "D#" in analysis.bars[1].detected_notes
    assert "Eb" not in analysis.bars[1].detected_notes


def test_key_aware_enharmonic_spelling() -> None:
    em_table = pitch_class_table_for_key("E", "minor")
    f_table = pitch_class_table_for_key("F", "major")
    assert respell_pitch_class("Eb", em_table) == "D#"
    assert respell_pitch_class("Gb", em_table) == "F#"
    assert respell_pitch_class("A#", f_table) == "Bb"


def test_evaluation_decomposes_root_quality_extensions_and_calibration() -> None:
    parsed = parse_detailed_chord("Am6(add9)")
    assert parsed.triad_quality == "minor"
    assert parsed.extensions == frozenset({"6", "9"})

    e5_b = parse_detailed_chord("E5/B")
    assert e5_b.triad_quality == "power"
    assert e5_b.bass_pc == 11  # B

    report = evaluate_progression(
        expected_chords=["Em", "Am6(add9)", "Am9", "C", "Gmaj7", "B"],
        predicted_items=[
            ("Em", 0.72, False),
            ("Asus2", 0.48, True),
            ("Am9", 0.65, False),
            ("C", 0.70, False),
            ("Gmaj7", 0.74, False),
            ("B/F#", 0.52, True),
        ],
    )
    assert report.root_accuracy == 1.0
    assert report.quality_accuracy == pytest.approx(5 / 6, abs=1e-3)
    assert report.extension_accuracy == pytest.approx(5 / 6, abs=1e-3)
    assert report.mean_conf_quality_right is not None
    assert report.mean_conf_quality_wrong is not None
    assert report.mean_conf_quality_right > report.mean_conf_quality_wrong


def test_extension_gate_rejects_cmaj7_without_b() -> None:
    """Cmaj7 must downgrade to C when B (major 7th) is not present in detected notes."""
    bass = [
        NoteEvent(
            pitch_midi=36, pitch_name="C2", pitch_class="C",
            start=0.0, end=2.0, duration=2.0, amplitude=0.85, source="bass",
        )
    ]
    other = [
        NoteEvent(
            pitch_midi=midi, pitch_name=name, pitch_class=pc,
            start=0.0, end=2.0, duration=2.0, amplitude=0.75, source="other",
        )
        for midi, name, pc in [(60, "C4", "C"), (64, "E4", "E"), (67, "G4", "G")]
    ]
    bar = fuse_bar(
        bar_number=1,
        start=0.0,
        end=2.0,
        section="verse",
        bass_events=bass,
        other_events=other,
        raw_candidates=[
            ChordCandidate(chord="Cmaj7", root="C", quality="major7", score=0.88),
            ChordCandidate(chord="C", root="C", quality="major", score=0.82),
        ],
    )
    assert bar.selected_chord == "C"
    assert all(c.chord != "Cmaj7" for c in bar.chord_candidates)


def test_extension_gate_rejects_bmaj7_without_a_sharp() -> None:
    """Bmaj7 must downgrade to B when A# (major 7th) is absent in detected notes."""
    em_table = pitch_class_table_for_key("E", "minor")
    bass = [
        NoteEvent(
            pitch_midi=47, pitch_name="B2", pitch_class="B",
            start=0.0, end=2.0, duration=2.0, amplitude=0.85, source="bass",
        )
    ]
    other = [
        NoteEvent(
            pitch_midi=midi, pitch_name=name, pitch_class=pc,
            start=0.0, end=2.0, duration=2.0, amplitude=0.75, source="other",
        )
        for midi, name, pc in [(59, "B3", "B"), (63, "D#4", "D#"), (66, "F#4", "F#")]
    ]
    bar = fuse_bar(
        bar_number=1,
        start=0.0,
        end=2.0,
        section="verse",
        bass_events=bass,
        other_events=other,
        raw_candidates=[
            ChordCandidate(chord="Bmaj7", root="B", quality="major7", score=0.80),
            ChordCandidate(chord="B", root="B", quality="major", score=0.74),
        ],
        pitch_table=em_table,
    )
    assert bar.selected_chord == "B"
    assert all(c.chord != "Bmaj7" for c in bar.chord_candidates)


def test_extension_gate_rejects_m9_without_ninth_and_keeps_gmaj7_with_f_sharp() -> None:
    """Am9 without B must not be assigned; Gmaj7 with F# detected must be preserved."""
    # Am9 missing B (9th) -> downgrades to Am
    am_other = [
        NoteEvent(
            pitch_midi=midi, pitch_name=name, pitch_class=pc,
            start=0.0, end=2.0, duration=2.0, amplitude=0.75, source="other",
        )
        for midi, name, pc in [(57, "A3", "A"), (60, "C4", "C"), (64, "E4", "E"), (67, "G4", "G")]
    ]
    bar_am = fuse_bar(
        bar_number=1,
        start=0.0,
        end=2.0,
        section="verse",
        bass_events=[],
        other_events=am_other,
        raw_candidates=[
            ChordCandidate(chord="Am9", root="A", quality="minor9", score=0.82),
            ChordCandidate(chord="Am7", root="A", quality="minor7", score=0.79),
        ],
    )
    assert bar_am.selected_chord in ("Am", "Am7")
    assert bar_am.selected_chord != "Am9"

    # Gmaj7 WITH F# present -> kept as Gmaj7
    gmaj7_other = [
        NoteEvent(
            pitch_midi=midi, pitch_name=name, pitch_class=pc,
            start=0.0, end=2.0, duration=2.0, amplitude=0.75, source="other",
        )
        for midi, name, pc in [(55, "G3", "G"), (59, "B3", "B"), (62, "D4", "D"), (66, "F#4", "F#")]
    ]
    bar_gmaj7 = fuse_bar(
        bar_number=2,
        start=2.0,
        end=4.0,
        section="verse",
        bass_events=[],
        other_events=gmaj7_other,
        raw_candidates=[
            ChordCandidate(chord="Gmaj7", root="G", quality="major7", score=0.86),
            ChordCandidate(chord="G", root="G", quality="major", score=0.78),
        ],
    )
    assert bar_gmaj7.selected_chord == "Gmaj7"


def test_sus2_sus4_equivalence_prioritizes_bass_root() -> None:
    """Asus2 {A,B,E} with E in bass -> Esus4; Esus4 {E,A,B} with A in bass -> Asus2."""
    bass_e = [
        NoteEvent(
            pitch_midi=40, pitch_name="E2", pitch_class="E",
            start=0.0, end=2.0, duration=2.0, amplitude=0.85, source="bass",
        )
    ]
    other_abe = [
        NoteEvent(
            pitch_midi=midi, pitch_name=name, pitch_class=pc,
            start=0.0, end=2.0, duration=2.0, amplitude=0.75, source="other",
        )
        for midi, name, pc in [(57, "A3", "A"), (59, "B3", "B"), (64, "E4", "E")]
    ]
    bar_e = fuse_bar(
        bar_number=1,
        start=0.0,
        end=2.0,
        section="verse",
        bass_events=bass_e,
        other_events=other_abe,
        raw_candidates=[ChordCandidate(chord="Asus2", root="A", quality="sus2", score=0.80)],
    )
    assert bar_e.selected_chord == "Esus4"

    bass_a = [
        NoteEvent(
            pitch_midi=45, pitch_name="A2", pitch_class="A",
            start=0.0, end=2.0, duration=2.0, amplitude=0.85, source="bass",
        )
    ]
    bar_a = fuse_bar(
        bar_number=2,
        start=0.0,
        end=2.0,
        section="verse",
        bass_events=bass_a,
        other_events=other_abe,
        raw_candidates=[ChordCandidate(chord="Esus4", root="E", quality="sus4", score=0.80)],
    )
    assert bar_a.selected_chord == "Asus2"


def test_relative_key_disambiguation_and_manual_override() -> None:
    """Section starts/ends + durations should break relative major/minor ties."""
    from music_tutor.models import BarAnalysis, KeyCandidate, SubBarChord

    def _bar(num: int, sec: str, chord: str, dur: float = 2.0) -> BarAnalysis:
        start = (num - 1) * dur
        end = num * dur
        return BarAnalysis(
            bar=num,
            start=start,
            end=end,
            section=sec,
            bass_notes=[],
            bass_events=[],
            detected_notes=[],
            note_events=[],
            chords=[
                SubBarChord(
                    start=start,
                    end=end,
                    chord=chord,
                    chord_candidates=[],
                    bass_notes=[],
                    detected_notes=[],
                    confidence=0.8,
                    uncertain=False,
                )
            ],
            chord_candidates=[],
            selected_chord=chord,
            confidence=0.8,
            uncertain=False,
        )

    raw_e_major = KeyEstimate(
        key="E major",
        tonic="E",
        mode="major",
        confidence=0.62,
        relative_key="C# minor",
        candidates=[
            KeyCandidate(key="E major", tonic="E", mode="major", confidence=0.62),
            KeyCandidate(key="C# minor", tonic="C#", mode="minor", confidence=0.56),
        ],
    )
    bars_csharp_minor = [
        _bar(1, "verse", "C#m"),
        _bar(2, "verse", "A"),
        _bar(3, "verse", "B"),
        _bar(4, "verse", "C#m"),
        _bar(5, "chorus", "C#m7"),
        _bar(6, "chorus", "E"),
        _bar(7, "chorus", "B"),
        _bar(8, "chorus", "C#m"),
    ]
    resolved = disambiguate_relative_key(raw_e_major, bars_csharp_minor)
    assert resolved.key == "C# minor"
    assert len(resolved.candidates) == 2

    # Manual override parses shorthand and sets user_override=True
    manual = parse_key_string("C#m")
    assert manual.key == "C# minor"
    assert manual.user_override is True
    assert manual.relative_key == "E major"





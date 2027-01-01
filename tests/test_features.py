"""Tests for Roman numeral analysis, MIDI/ChordPro/Text export, and stems API endpoints."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from music_tutor.exporter import export_chordpro, export_leadsheet_text, export_midi
from music_tutor.models import (
    BarAnalysis,
    ChordCandidate,
    KeyEstimate,
    SectionSegment,
    SongAnalysis,
    SubBarChord,
)
from music_tutor.server import create_app
from music_tutor.storage import JobStatus, SongStore
from music_tutor.theory import chord_to_midi_pitches, chord_to_roman_numeral


def _sample_analysis(song_id: str = "abc1234567890def") -> SongAnalysis:
    return SongAnalysis(
        song_id=song_id,
        filename="demo_track.wav",
        duration=8.0,
        bpm=120.0,
        beats=[0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5],
        downbeats=[0.0, 2.0, 4.0, 6.0],
        key=KeyEstimate(
            key="C major",
            tonic="C",
            mode="major",
            confidence=0.9,
            relative_key="A minor",
        ),
        sections=[
            SectionSegment(label="verse", start=0.0, end=4.0),
            SectionSegment(label="chorus", start=4.0, end=8.0),
        ],
        bars=[
            BarAnalysis(
                bar=1,
                start=0.0,
                end=2.0,
                section="verse",
                bass_notes=["C"],
                bass_events=[],
                detected_notes=["C", "E", "G"],
                note_events=[],
                chords=[
                    SubBarChord(
                        start=0.0,
                        end=2.0,
                        chord="C",
                        chord_candidates=[ChordCandidate(chord="C", root="C", quality="major", score=0.92)],
                        bass_notes=["C"],
                        detected_notes=["C", "E", "G"],
                        confidence=0.92,
                        uncertain=False,
                    )
                ],
                chord_candidates=[ChordCandidate(chord="C", root="C", quality="major", score=0.92)],
                selected_chord="C",
                confidence=0.92,
                uncertain=False,
            ),
            BarAnalysis(
                bar=2,
                start=2.0,
                end=4.0,
                section="verse",
                bass_notes=["A", "F"],
                bass_events=[],
                detected_notes=["A", "C", "E", "F"],
                note_events=[],
                chords=[
                    SubBarChord(
                        start=2.0,
                        end=3.0,
                        chord="Am",
                        chord_candidates=[ChordCandidate(chord="Am", root="A", quality="minor", score=0.88)],
                        bass_notes=["A"],
                        detected_notes=["A", "C", "E"],
                        confidence=0.88,
                        uncertain=False,
                    ),
                    SubBarChord(
                        start=3.0,
                        end=4.0,
                        chord="F",
                        chord_candidates=[ChordCandidate(chord="F", root="F", quality="major", score=0.85)],
                        bass_notes=["F"],
                        detected_notes=["F", "A", "C"],
                        confidence=0.85,
                        uncertain=False,
                    ),
                ],
                chord_candidates=[ChordCandidate(chord="Am", root="A", quality="minor", score=0.88)],
                selected_chord="Am | F",
                confidence=0.865,
                uncertain=False,
            ),
            BarAnalysis(
                bar=3,
                start=4.0,
                end=6.0,
                section="chorus",
                bass_notes=["G"],
                bass_events=[],
                detected_notes=["G", "B", "D", "F"],
                note_events=[],
                chords=[
                    SubBarChord(
                        start=4.0,
                        end=6.0,
                        chord="G7",
                        chord_candidates=[ChordCandidate(chord="G7", root="G", quality="dominant7", score=0.9)],
                        bass_notes=["G"],
                        detected_notes=["G", "B", "D", "F"],
                        confidence=0.9,
                        uncertain=False,
                    )
                ],
                chord_candidates=[ChordCandidate(chord="G7", root="G", quality="dominant7", score=0.9)],
                selected_chord="G7",
                confidence=0.9,
                uncertain=False,
            ),
        ],
    )


def test_roman_numerals_major_and_minor() -> None:
    assert chord_to_roman_numeral("C", "C", "major") == "I"
    assert chord_to_roman_numeral("Dm7", "C", "major") == "ii7"
    assert chord_to_roman_numeral("G7", "C", "major") == "V7"
    assert chord_to_roman_numeral("Am | F", "C", "major") == "vi | IV"
    assert chord_to_roman_numeral("Bm7b5", "C", "major") == "viiø7"
    assert chord_to_roman_numeral("G/B", "C", "major") == "V/B"
    assert chord_to_roman_numeral("Am", "A", "minor") == "i"
    assert chord_to_roman_numeral("F", "A", "minor") == "VI"
    assert chord_to_roman_numeral("E7", "A", "minor") == "V7"
    assert chord_to_roman_numeral("N", "C", "major") is None


def test_midi_and_text_exporters() -> None:
    analysis = _sample_analysis()
    assert chord_to_midi_pitches("C") == [48, 60, 64, 67]

    midi_bytes = export_midi(analysis)
    assert midi_bytes.startswith(b"MThd")
    assert b"MTrk" in midi_bytes
    assert len(midi_bytes) > 60

    cho = export_chordpro(analysis)
    assert "{title: demo_track.wav}" in cho
    assert "{key: C major}" in cho
    assert "[Am] [F]" in cho

    txt = export_leadsheet_text(analysis)
    assert "demo_track.wav" in txt
    assert "Am | F" in txt
    assert "vi | IV" in txt


def test_stems_export_and_roman_endpoints(tmp_path: Path) -> None:
    store = SongStore(root_dir=tmp_path / "web_songs")
    cache_root = tmp_path / "cache"
    analysis = _sample_analysis()
    store.save_analysis(analysis)
    store.set_status(
        JobStatus(
            song_id=analysis.song_id,
            filename=analysis.filename,
            status="ready",
            progress="Listo",
        )
    )

    # Create fake stem wav files in cache_root/<song_id>/stems
    stems_dir = cache_root / analysis.song_id / "stems"
    stems_dir.mkdir(parents=True, exist_ok=True)
    for stem in ("vocals", "bass", "drums", "other"):
        (stems_dir / f"{stem}.wav").write_bytes(b"RIFF\x24\x00\x00\x00WAVEfmt ")

    app = create_app(store=store, cache_root=cache_root)
    client = TestClient(app)

    # 1. GET analysis enriches Roman numerals automatically
    res = client.get(f"/api/v1/songs/{analysis.song_id}")
    assert res.status_code == 200
    body = res.json()
    assert body["bars"][0]["roman_numeral"] == "I"
    assert body["bars"][1]["roman_numeral"] == "vi | IV"
    assert body["bars"][1]["chords"][0]["roman_numeral"] == "vi"
    assert body["bars"][1]["chords"][1]["roman_numeral"] == "IV"

    # 2. PATCH bar chord recalculates Roman numeral
    res_patch = client.patch(
        f"/api/v1/songs/{analysis.song_id}/bars/1",
        json={"user_chord": "Fmaj7"},
    )
    assert res_patch.status_code == 200
    assert res_patch.json()["bars"][0]["roman_numeral"] == "IVmaj7"

    # 3. PATCH key recalculates Roman numerals for all bars
    res_key = client.patch(
        f"/api/v1/songs/{analysis.song_id}/key",
        json={"key": "A minor"},
    )
    assert res_key.status_code == 200
    assert res_key.json()["bars"][1]["roman_numeral"] == "i | VI"

    # 4. Stems discovery & streaming
    res_stems = client.get(f"/api/v1/songs/{analysis.song_id}/stems")
    assert res_stems.status_code == 200
    assert res_stems.json() == {
        "available": True,
        "stems": ["vocals", "bass", "drums", "other"],
    }

    res_bass = client.get(f"/api/v1/songs/{analysis.song_id}/stems/bass")
    assert res_bass.status_code == 200
    assert res_bass.content.startswith(b"RIFF")

    res_bad_stem = client.get(f"/api/v1/songs/{analysis.song_id}/stems/guitar")
    assert res_bad_stem.status_code == 400

    # 5. Export endpoints
    for fmt, expected_ct in (
        ("midi", "audio/midi"),
        ("chordpro", "text/plain"),
        ("txt", "text/plain"),
        ("json", "application/json"),
    ):
        r = client.get(f"/api/v1/songs/{analysis.song_id}/export?format={fmt}")
        assert r.status_code == 200
        assert expected_ct in r.headers["content-type"]
        assert "attachment; filename=" in r.headers["content-disposition"]

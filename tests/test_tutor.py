"""Unit tests for the Gemini music tutor service (mocked API, no network)."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest

from music_tutor.cli import _parse_bar_range
from music_tutor.models import (
    BarAnalysis,
    ChordCandidate,
    KeyCandidate,
    KeyEstimate,
    SectionSegment,
    SongAnalysis,
    SubBarChord,
)
from music_tutor.tutor import (
    DEFAULT_GEMINI_MODEL,
    TUTOR_SYSTEM_PROMPT,
    ChatMessage,
    GeminiMusicTutor,
    build_analysis_context,
)


def _sample_analysis() -> SongAnalysis:
    return SongAnalysis(
        song_id="abc123",
        filename="demo.mp3",
        duration=12.0,
        bpm=80.0,
        beats=[i * 0.75 for i in range(16)],
        downbeats=[0.0, 3.0, 6.0, 9.0],
        key=KeyEstimate(
            key="E minor",
            tonic="E",
            mode="minor",
            confidence=0.78,
            relative_key="G major",
            candidates=[
                KeyCandidate(key="E minor", tonic="E", mode="minor", confidence=0.78),
                KeyCandidate(key="G major", tonic="G", mode="major", confidence=0.13),
            ],
            ambiguous_relative=False,
        ),
        sections=[SectionSegment(label="intro", start=0.0, end=12.0)],
        bars=[
            BarAnalysis(
                bar=1,
                start=0.0,
                end=3.0,
                local_bpm=80.0,
                section="intro",
                bass_notes=["E"],
                bass_events=[],
                detected_notes=["E", "G", "B"],
                note_events=[],
                chords=[
                    SubBarChord(
                        start=0.0, end=3.0, chord="Em",
                        chord_candidates=[ChordCandidate(chord="Em", root="E", quality="minor", score=0.85)],
                        bass_notes=["E"], detected_notes=["E", "G", "B"],
                        confidence=0.80, uncertain=False,
                    )
                ],
                chord_candidates=[ChordCandidate(chord="Em", root="E", quality="minor", score=0.85)],
                selected_chord="Em",
                confidence=0.80,
                uncertain=False,
            ),
            BarAnalysis(
                bar=2,
                start=3.0,
                end=6.0,
                local_bpm=80.0,
                section="intro",
                bass_notes=["A", "B"],
                bass_events=[],
                detected_notes=["A", "B", "E", "G", "C", "F#"],
                note_events=[],
                chords=[
                    SubBarChord(
                        start=3.0, end=4.5, chord="Asus2",
                        chord_candidates=[ChordCandidate(chord="Asus2", root="A", quality="sus2", score=0.60)],
                        bass_notes=["A"], detected_notes=["A", "B", "E"],
                        confidence=0.50, uncertain=True,
                    ),
                    SubBarChord(
                        start=4.5, end=6.0, chord="Am9",
                        chord_candidates=[ChordCandidate(chord="Am9", root="A", quality="minor9", score=0.72)],
                        bass_notes=["A", "B"], detected_notes=["A", "B", "C", "E", "G", "F#"],
                        confidence=0.70, uncertain=False,
                    ),
                ],
                chord_candidates=[
                    ChordCandidate(chord="Asus2", root="A", quality="sus2", score=0.60),
                    ChordCandidate(chord="Am", root="A", quality="minor", score=0.55),
                ],
                selected_chord="Asus2 | Am9",
                confidence=0.60,
                uncertain=True,
            ),
            BarAnalysis(
                bar=3,
                start=6.0,
                end=9.0,
                local_bpm=80.0,
                section="intro",
                bass_notes=[],
                bass_events=[],
                detected_notes=[],
                note_events=[],
                chords=[],
                chord_candidates=[ChordCandidate(chord="C", root="C", quality="major", score=0.82)],
                selected_chord="C",
                confidence=0.82,
                uncertain=False,
                user_chord="Cmaj7",
            ),
        ],
        metadata={"bpm_range": [80.0, 80.0]},
    )


class _FakeModels:
    def __init__(self, reply: str = "Explicación armónica de prueba.") -> None:
        self.reply = reply
        self.calls: list[dict[str, Any]] = []

    def generate_content(self, *, model: str, contents: Any, config: Any) -> Any:
        self.calls.append({"model": model, "contents": contents, "config": config})
        return SimpleNamespace(text=self.reply)


class _FakeClient:
    def __init__(self, reply: str = "Explicación armónica de prueba.") -> None:
        self.models = _FakeModels(reply=reply)


def test_system_prompt_enforces_all_four_tutor_rules() -> None:
    prompt_lower = TUTOR_SYSTEM_PROMPT.lower()
    assert "función armónica" in prompt_lower
    assert "progresión nueva" in prompt_lower
    assert "uncertain" in prompt_lower
    assert "no inventes notas" in prompt_lower


def test_build_analysis_context_scopes_bars_respects_user_chord_and_never_invents_notes() -> None:
    analysis = _sample_analysis()
    ctx, bar_range, uncertain_bars = build_analysis_context(
        analysis,
        start_bar=2,
        end_bar=3,
        override_key="G major",
    )

    assert bar_range == (2, 3)
    assert len(ctx["bars"]) == 2
    assert ctx["key"]["key"] == "G major"
    assert ctx["key"]["user_override"] is True

    # Bar 2 is uncertain and includes sub_chords
    bar2 = ctx["bars"][0]
    assert bar2["bar"] == 2
    assert bar2["uncertain"] is True
    assert len(bar2["sub_chords"]) == 2
    assert uncertain_bars == [2]

    # Bar 3 has user_chord override and empty detected_notes (must remain empty!)
    bar3 = ctx["bars"][1]
    assert bar3["chord"] == "Cmaj7"
    assert bar3["user_corrected"] is True
    assert bar3["detected_chord"] == "C"
    assert bar3["detected_notes"] == []
    assert bar3["bass_notes"] == []


def test_tutor_raises_clear_error_without_api_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    tutor = GeminiMusicTutor(api_key="")
    with pytest.raises(RuntimeError, match="GEMINI_API_KEY"):
        tutor.ask(_sample_analysis(), "¿Qué función tiene el compás 1?")


def test_tutor_ask_uses_gemini_3_8_flash_and_multi_turn_history() -> None:
    fake_client = _FakeClient(reply="En el compás 1, Em es la tónica (i).")
    tutor = GeminiMusicTutor(api_key="test-key", client=fake_client)

    history = [
        ChatMessage(role="user", content="¿Cuál es la tonalidad?"),
        ChatMessage(role="model", content="La tonalidad es Mi menor."),
    ]
    resp = tutor.ask(
        _sample_analysis(),
        "¿Qué pasa en el compás 2?",
        start_bar=1,
        end_bar=2,
        history=history,
    )

    assert resp.model == DEFAULT_GEMINI_MODEL
    assert resp.bar_range == (1, 2)
    assert resp.uncertain_bars == [2]
    assert "tónica" in resp.answer

    assert len(fake_client.models.calls) == 1
    call = fake_client.models.calls[0]
    assert call["model"] == "gemini-3.8-flash"
    assert len(call["contents"]) == 3  # 2 history messages + new question
    assert "Asus2 | Am9" in call["contents"][0]["parts"][0]["text"]
    assert call["config"].system_instruction == TUTOR_SYSTEM_PROMPT


def test_parse_bar_range() -> None:
    assert _parse_bar_range("1-8") == (1, 8)
    assert _parse_bar_range("4") == (4, 4)
    assert _parse_bar_range(None) == (None, None)

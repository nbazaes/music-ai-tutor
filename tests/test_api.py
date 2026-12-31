"""Integration tests for the FastAPI backend and local song store."""

from __future__ import annotations

import time
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from fastapi.testclient import TestClient

from music_tutor.models import (
    BarAnalysis,
    ChordCandidate,
    KeyCandidate,
    KeyEstimate,
    SectionSegment,
    SongAnalysis,
    SubBarChord,
)
from music_tutor.server import create_app
from music_tutor.storage import SongStore
from music_tutor.tutor import GeminiMusicTutor
from tests.synth import synthesize_progression_wav


class _MockModels:
    def __init__(self, reply: str = "Em funciona como tónica (i).") -> None:
        self.reply = reply
        self.last_call: dict[str, Any] | None = None

    def generate_content(self, *, model: str, contents: Any, config: Any) -> Any:
        self.last_call = {"model": model, "contents": contents, "config": config}
        return SimpleNamespace(text=self.reply)


class _MockClient:
    def __init__(self, reply: str = "Em funciona como tónica (i).") -> None:
        self.models = _MockModels(reply=reply)


def _fake_analyze_song(
    *,
    audio_path: Path,
    chord_backend: str = "cqt",
    cache_root: Path | None = None,
    use_cache: bool = True,
    override_key: str | None = None,
    on_progress: Any = None,
) -> SongAnalysis:
    if on_progress:
        on_progress("Analizando audio de prueba...")
    return SongAnalysis(
        song_id="ignored",
        filename=audio_path.name,
        duration=4.0,
        bpm=120.0,
        beats=[0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5],
        downbeats=[0.0, 2.0],
        key=KeyEstimate(
            key="E minor",
            tonic="E",
            mode="minor",
            confidence=0.78,
            relative_key="G major",
            candidates=[
                KeyCandidate(key="E minor", tonic="E", mode="minor", confidence=0.78),
                KeyCandidate(key="G major", tonic="G", mode="major", confidence=0.20),
            ],
            ambiguous_relative=False,
        ),
        sections=[SectionSegment(label="intro", start=0.0, end=4.0)],
        bars=[
            BarAnalysis(
                bar=1,
                start=0.0,
                end=2.0,
                local_bpm=120.0,
                section="intro",
                bass_notes=["E"],
                bass_events=[],
                detected_notes=["E", "G", "B"],
                note_events=[],
                chords=[
                    SubBarChord(
                        start=0.0, end=2.0, chord="Em",
                        chord_candidates=[ChordCandidate(chord="Em", root="E", quality="minor", score=0.88)],
                        bass_notes=["E"], detected_notes=["E", "G", "B"],
                        confidence=0.82, uncertain=False,
                    )
                ],
                chord_candidates=[ChordCandidate(chord="Em", root="E", quality="minor", score=0.88)],
                selected_chord="Em",
                confidence=0.82,
                uncertain=False,
            ),
            BarAnalysis(
                bar=2,
                start=2.0,
                end=4.0,
                local_bpm=120.0,
                section="intro",
                bass_notes=["B"],
                bass_events=[],
                detected_notes=["B", "D#", "F#"],
                note_events=[],
                chords=[
                    SubBarChord(
                        start=2.0, end=4.0, chord="B",
                        chord_candidates=[ChordCandidate(chord="B", root="B", quality="major", score=0.74)],
                        bass_notes=["B"], detected_notes=["B", "D#", "F#"],
                        confidence=0.74, uncertain=False,
                    )
                ],
                chord_candidates=[ChordCandidate(chord="B", root="B", quality="major", score=0.74)],
                selected_chord="B",
                confidence=0.74,
                uncertain=False,
            ),
        ],
    )


def _wait_ready(client: TestClient, song_id: str, timeout: float = 3.0) -> dict[str, Any]:
    deadline = time.time() + timeout
    while time.time() < deadline:
        resp = client.get(f"/api/v1/songs/{song_id}/status")
        assert resp.status_code == 200
        data = resp.json()
        if data["status"] in ("ready", "error"):
            return data
        time.sleep(0.05)
    raise AssertionError("Timed out waiting for background analysis")


def test_full_web_api_flow(tmp_path: Path) -> None:
    wav_path, _ = synthesize_progression_wav(
        tmp_path / "demo.wav",
        [([40], [64, 67, 71]), ([47], [59, 63, 66])],
        bar_duration=2.0,
    )
    store = SongStore(root_dir=tmp_path / "web_songs")
    mock_client = _MockClient(reply="Em es la tónica (i) y B es la dominante (V).")
    tutor = GeminiMusicTutor(api_key="test-key", client=mock_client)
    app = create_app(store=store, tutor=tutor, analyzer=_fake_analyze_song, cache_root=tmp_path)
    client = TestClient(app)

    # 1. Root discovery JSON (no HTML) & health & CORS
    root = client.get("/", headers={"Origin": "http://localhost:5173"})
    assert root.status_code == 200
    assert root.headers["content-type"].startswith("application/json")
    assert root.headers.get("access-control-allow-origin") == "http://localhost:5173"
    assert root.json()["api_prefix"] == "/api/v1"

    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json()["gemini_configured"] is True
    assert health.json()["status"] == "ok"

    # 2. Upload audio
    with wav_path.open("rb") as fh:
        up = client.post("/api/v1/songs", files={"file": ("demo.wav", fh, "audio/wav")})
    assert up.status_code == 202
    song_id = up.json()["song_id"]

    status = _wait_ready(client, song_id)
    assert status["status"] == "ready"

    # 3. List songs & fetch analysis
    listed = client.get("/api/v1/songs")
    assert listed.status_code == 200
    assert any(s["song_id"] == song_id for s in listed.json())

    analysis_resp = client.get(f"/api/v1/songs/{song_id}")
    assert analysis_resp.status_code == 200
    data = analysis_resp.json()
    assert data["key"]["key"] == "E minor"
    assert len(data["bars"]) == 2

    # 4. Audio streaming supports HTTP Range for loop seeking
    audio_resp = client.get(f"/api/v1/songs/{song_id}/audio", headers={"Range": "bytes=0-1023"})
    assert audio_resp.status_code in (200, 206)
    assert len(audio_resp.content) > 0

    # 5. Manual chord correction on bar 1
    patch_bar = client.patch(f"/api/v1/songs/{song_id}/bars/1", json={"user_chord": "Em9"})
    assert patch_bar.status_code == 200
    assert patch_bar.json()["bars"][0]["user_chord"] == "Em9"

    # 6. Manual key override to flat key (F minor) respells D# -> Eb
    patch_key = client.patch(f"/api/v1/songs/{song_id}/key", json={"key": "F minor"})
    assert patch_key.status_code == 200
    patched = patch_key.json()
    assert patched["key"]["key"] == "F minor"
    assert patched["key"]["user_override"] is True
    assert "Eb" in patched["bars"][1]["detected_notes"]
    assert "D#" not in patched["bars"][1]["detected_notes"]

    # 7. Chat with tutor passes corrected chord and bar range
    chat = client.post(
        f"/api/v1/songs/{song_id}/chat",
        json={"question": "Explícame estos 2 compases", "start_bar": 1, "end_bar": 2, "history": []},
    )
    assert chat.status_code == 200
    assert "tónica" in chat.json()["answer"]
    assert mock_client.models.last_call is not None
    sent_text = mock_client.models.last_call["contents"][0]["parts"][0]["text"]
    assert "Em9" in sent_text
    assert "F minor" in sent_text

    # 8. Delete song
    deleted = client.delete(f"/api/v1/songs/{song_id}")
    assert deleted.status_code == 204
    assert client.get(f"/api/v1/songs/{song_id}").status_code == 404


def test_upload_rejects_unsupported_extension(tmp_path: Path) -> None:
    store = SongStore(root_dir=tmp_path / "web_songs")
    app = create_app(store=store, tutor=GeminiMusicTutor(api_key="x", client=_MockClient()))
    client = TestClient(app)

    resp = client.post("/api/v1/songs", files={"file": ("notes.txt", b"hello", "text/plain")})
    assert resp.status_code == 400


def test_chat_returns_friendly_503_when_gemini_is_overloaded(tmp_path: Path) -> None:
    class _OverloadedModels:
        def generate_content(self, **kwargs: Any) -> Any:
            err = RuntimeError("503 UNAVAILABLE. This model is currently experiencing high demand.")
            raise err

    class _OverloadedClient:
        models = _OverloadedModels()

    wav_path, _ = synthesize_progression_wav(
        tmp_path / "demo.wav",
        [([40], [64, 67, 71])],
        bar_duration=2.0,
    )
    store = SongStore(root_dir=tmp_path / "web_songs")
    tutor = GeminiMusicTutor(api_key="test-key", client=_OverloadedClient())
    app = create_app(store=store, tutor=tutor, analyzer=_fake_analyze_song, cache_root=tmp_path)
    client = TestClient(app)

    with wav_path.open("rb") as fh:
        up = client.post("/api/v1/songs", files={"file": ("demo.wav", fh, "audio/wav")})
    song_id = up.json()["song_id"]
    _wait_ready(client, song_id)

    resp = client.post(
        f"/api/v1/songs/{song_id}/chat",
        json={"question": "¿Qué pasa en el compás 1?", "start_bar": 1, "end_bar": 1, "history": []},
    )
    assert resp.status_code == 503
    detail = resp.json()["detail"]
    assert "saturado" in detail
    assert "503" in detail


def test_general_chat_without_song(tmp_path: Path) -> None:
    store = SongStore(root_dir=tmp_path / "web_songs")
    mock_client = _MockClient()
    tutor = GeminiMusicTutor(api_key="test-key", client=mock_client)
    app = create_app(store=store, tutor=tutor, cache_root=tmp_path)
    client = TestClient(app)

    resp = client.post(
        "/api/v1/chat",
        json={"question": "¿Cómo funciona una cadencia II-V-I?", "history": []},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert "tónica" in body["answer"]
    assert body["bar_range"] is None
    assert body["uncertain_bars"] == []
    assert mock_client.models.last_call is not None
    assert "II-V-I" in mock_client.models.last_call["contents"][0]["parts"][0]["text"]


def test_streaming_chat_endpoints(tmp_path: Path) -> None:
    class _Chunk:
        def __init__(self, text: str) -> None:
            self.text = text

    class _StreamModels:
        def generate_content_stream(self, **kwargs: Any) -> Any:
            yield _Chunk("Hola ")
            yield _Chunk("**músico**!")

    class _StreamClient:
        models = _StreamModels()

    store = SongStore(root_dir=tmp_path / "web_songs")
    tutor = GeminiMusicTutor(api_key="test-key", client=_StreamClient())
    app = create_app(store=store, tutor=tutor, cache_root=tmp_path)
    client = TestClient(app)

    resp = client.post(
        "/api/v1/chat/stream",
        json={"question": "Salúdame", "history": []},
    )
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/event-stream")
    lines = [line for line in resp.text.splitlines() if line.startswith("data: ")]
    assert len(lines) == 3
    assert '"type": "delta"' in lines[0]
    assert "Hola " in lines[0]
    assert "**músico**!" in lines[1]
    assert '"type": "done"' in lines[2]


def test_categories_projects_and_composition_context(tmp_path: Path) -> None:
    wav_path, _ = synthesize_progression_wav(
        tmp_path / "idea_propia.wav",
        [([40], [64, 67, 71]), ([47], [63, 66, 71])],
        bar_duration=2.0,
    )
    store = SongStore(root_dir=tmp_path / "web_songs")
    mock_client = _MockClient()
    tutor = GeminiMusicTutor(api_key="test-key", client=mock_client)
    app = create_app(store=store, tutor=tutor, analyzer=_fake_analyze_song, cache_root=tmp_path)
    client = TestClient(app)

    # 1. Create a composition project
    proj_resp = client.post(
        "/api/v1/projects",
        json={"name": "EP Acústico", "goal": "Balada nostálgica en Mi menor", "target_key": "E minor"},
    )
    assert proj_resp.status_code == 201
    project_id = proj_resp.json()["project_id"]

    # 2. Upload song as "own" linked to the project
    with wav_path.open("rb") as fh:
        up = client.post(
            "/api/v1/songs",
            files={"file": ("idea_propia.wav", fh, "audio/wav")},
            data={"category": "own", "project_id": project_id},
        )
    assert up.status_code == 202
    song_id = up.json()["song_id"]
    _wait_ready(client, song_id)

    # 3. Filter songs by category
    own_list = client.get("/api/v1/songs?category=own").json()
    ref_list = client.get("/api/v1/songs?category=reference").json()
    assert len(own_list) == 1
    assert own_list[0]["category"] == "own"
    assert own_list[0]["project_id"] == project_id
    assert len(ref_list) == 0

    # 4. General composition chat injects the project & own song harmonic digest
    chat = client.post(
        "/api/v1/chat",
        json={
            "question": "¿Cómo puedo desarrollar el puente de mi canción?",
            "project_id": project_id,
            "include_own_songs": True,
        },
    )
    assert chat.status_code == 200
    assert mock_client.models.last_call is not None
    sent_text = mock_client.models.last_call["contents"][0]["parts"][0]["text"]
    assert "EP Acústico" in sent_text
    assert "idea_propia.wav" in sent_text

    # 5. Move song category to reference
    moved = client.patch(
        f"/api/v1/songs/{song_id}/meta",
        json={"category": "reference", "project_id": None},
    )
    assert moved.status_code == 200
    assert moved.json()["category"] == "reference"
    assert moved.json()["project_id"] is None

    # 6. Delete project
    del_proj = client.delete(f"/api/v1/projects/{project_id}")
    assert del_proj.status_code == 204





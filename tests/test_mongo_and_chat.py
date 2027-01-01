"""Tests for MongoSongStore, Composition Projects API, SSE streaming, chat persistence, and staged progress."""

from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from fastapi.testclient import TestClient

from music_tutor.models import (
    BarAnalysis,
    ChordCandidate,
    KeyEstimate,
    SectionSegment,
    SongAnalysis,
    SubBarChord,
)
from music_tutor.mongo_store import MongoSongStore
from music_tutor.server import _infer_progress_stage, create_app
from music_tutor.storage import JobStatus, SongStore
from music_tutor.tutor import ChatMessage, TutorResponse


class _FakeCursor:
    def __init__(self, docs: list[dict[str, Any]]) -> None:
        self._docs = list(docs)

    def sort(self, key: str, direction: int = 1) -> _FakeCursor:
        self._docs.sort(key=lambda d: d.get(key, ""), reverse=(direction < 0))
        return self

    def limit(self, n: int) -> _FakeCursor:
        self._docs = self._docs[:n]
        return self

    def __iter__(self) -> Iterator[dict[str, Any]]:
        return iter(self._docs)


class _FakeCollection:
    def __init__(self) -> None:
        self._docs: dict[str, dict[str, Any]] = {}

    def create_index(self, *_args: Any, **_kwargs: Any) -> None:
        return None

    @staticmethod
    def _matches(doc: dict[str, Any], query: dict[str, Any]) -> bool:
        for k, v in query.items():
            if isinstance(v, dict) and "$in" in v:
                if doc.get(k) not in v["$in"]:
                    return False
            elif doc.get(k) != v:
                return False
        return True

    def find_one(
        self, query: dict[str, Any], projection: dict[str, int] | None = None
    ) -> dict[str, Any] | None:
        for doc in self._docs.values():
            if self._matches(doc, query):
                return self._apply_projection(doc, projection)
        return None

    def find(
        self, query: dict[str, Any], projection: dict[str, int] | None = None
    ) -> _FakeCursor:
        matched = [
            self._apply_projection(doc, projection)
            for doc in self._docs.values()
            if self._matches(doc, query)
        ]
        return _FakeCursor(matched)

    @staticmethod
    def _apply_projection(
        doc: dict[str, Any], projection: dict[str, int] | None
    ) -> dict[str, Any]:
        if not projection:
            return dict(doc)
        if any(v == 0 for v in projection.values()):
            return {k: v for k, v in doc.items() if projection.get(k, 1) != 0}
        return {k: v for k, v in doc.items() if k == "_id" or projection.get(k) == 1}

    def insert_one(self, doc: dict[str, Any]) -> SimpleNamespace:
        self._docs[doc["_id"]] = dict(doc)
        return SimpleNamespace(inserted_id=doc["_id"])

    def update_one(
        self, query: dict[str, Any], update: dict[str, Any], upsert: bool = False
    ) -> SimpleNamespace:
        key = query.get("_id")
        existing = self._docs.get(key) if key is not None else None
        if existing is None:
            if not upsert:
                return SimpleNamespace(matched_count=0)
            doc: dict[str, Any] = {"_id": key}
            for k, v in update.get("$setOnInsert", {}).items():
                doc[k] = v
            for k, v in update.get("$set", {}).items():
                doc[k] = v
            self._docs[key] = doc
            return SimpleNamespace(matched_count=0)

        for k, v in update.get("$set", {}).items():
            existing[k] = v
        return SimpleNamespace(matched_count=1)

    def update_many(
        self, query: dict[str, Any], update: dict[str, Any]
    ) -> SimpleNamespace:
        count = 0
        for doc in self._docs.values():
            if self._matches(doc, query):
                for k, v in update.get("$set", {}).items():
                    doc[k] = v
                count += 1
        return SimpleNamespace(matched_count=count)

    def delete_one(self, query: dict[str, Any]) -> SimpleNamespace:
        key = query.get("_id")
        if key in self._docs:
            del self._docs[key]
            return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)


class _FakeMongoClient:
    def __init__(self) -> None:
        self._dbs: dict[str, dict[str, _FakeCollection]] = {}

    def __getitem__(self, db_name: str) -> dict[str, _FakeCollection]:
        if db_name not in self._dbs:
            self._dbs[db_name] = {
                "songs": _FakeCollection(),
                "projects": _FakeCollection(),
                "chats": _FakeCollection(),
            }
        return self._dbs[db_name]


class _FakeStreamingTutor:
    model = "fake-tutor-1.0"
    provider = "gemini"
    api_key = "fake-key"

    def ask(self, analysis: SongAnalysis, question: str, **_kwargs: Any) -> TutorResponse:
        return TutorResponse(
            answer=f"Respuesta sobre {analysis.filename}: {question}",
            model=self.model,
            bar_range=(1, len(analysis.bars)),
            uncertain_bars=[],
        )

    def stream_ask(self, analysis: SongAnalysis, question: str, **_kwargs: Any) -> Iterator[str]:
        yield "Acorde "
        yield f"{analysis.bars[0].selected_chord} "
        yield "en contexto."

    def ask_general(self, question: str, **_kwargs: Any) -> TutorResponse:
        return TutorResponse(
            answer=f"Sugerencia general para: {question}",
            model=self.model,
            bar_range=None,
            uncertain_bars=[],
        )

    def stream_ask_general(self, question: str, **_kwargs: Any) -> Iterator[str]:
        yield "Prueba "
        yield "Am - F - C - G"


def _make_analysis(song_id: str = "1122334455667788") -> SongAnalysis:
    return SongAnalysis(
        song_id=song_id,
        filename="idea_propia.wav",
        duration=4.0,
        bpm=120.0,
        beats=[0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5],
        downbeats=[0.0, 2.0],
        key=KeyEstimate(
            key="A minor",
            tonic="A",
            mode="minor",
            confidence=0.91,
            relative_key="C major",
        ),
        sections=[SectionSegment(label="verse", start=0.0, end=4.0)],
        bars=[
            BarAnalysis(
                bar=1,
                start=0.0,
                end=2.0,
                section="verse",
                bass_notes=["A"],
                bass_events=[],
                detected_notes=["A", "C", "E"],
                note_events=[],
                chords=[
                    SubBarChord(
                        start=0.0,
                        end=2.0,
                        chord="Am",
                        chord_candidates=[
                            ChordCandidate(chord="Am", root="A", quality="minor", score=0.9)
                        ],
                        bass_notes=["A"],
                        detected_notes=["A", "C", "E"],
                        confidence=0.9,
                        uncertain=False,
                    )
                ],
                chord_candidates=[
                    ChordCandidate(chord="Am", root="A", quality="minor", score=0.9)
                ],
                selected_chord="Am",
                confidence=0.9,
                uncertain=False,
            )
        ],
    )


def test_infer_progress_stages() -> None:
    assert _infer_progress_stage("Paso 1/4: Separando pistas con Demucs...") == ("separation", 18)
    assert _infer_progress_stage("Paso 2/4: Detectando tempo, compases y secciones...") == (
        "structure",
        40,
    )
    assert _infer_progress_stage("Paso 3/4: Detectando acordes (cqt)...") == ("chords", 60)
    assert _infer_progress_stage("Paso 3/4: Transcribiendo notas (Basic Pitch)...") == ("notes", 74)
    assert _infer_progress_stage("Paso 3/4: Estimando tonalidad global...") == ("key", 84)
    assert _infer_progress_stage("Paso 4/4: Fusionando bajo, notas...") == ("fusion", 92)
    assert _infer_progress_stage("Análisis completado.") == ("done", 100)


def test_mongo_song_store_full_lifecycle(tmp_path: Path) -> None:
    client = _FakeMongoClient()
    store = MongoSongStore(
        "mongodb://fake:27017",
        db_name="test_db",
        audio_root=tmp_path / "audio",
        client=client,
    )

    # Upload + status with progress_pct & stage
    song_id, audio_path = store.save_upload("idea_propia.wav", b"RIFFfakewavbytes")
    assert audio_path.exists()
    store.set_status(
        JobStatus(
            song_id=song_id,
            filename="idea_propia.wav",
            status="running",
            progress="Paso 2/4: Detectando tempo...",
            progress_pct=40,
            stage="structure",
            category="own",
        )
    )
    st = store.get_status(song_id)
    assert st is not None
    assert st.progress_pct == 40
    assert st.stage == "structure"

    # Save analysis + edit chord & key (verifying Roman numerals update)
    analysis = _make_analysis(song_id=song_id)
    store.save_analysis(analysis)
    updated = store.update_bar_chord(song_id, 1, "Fmaj7")
    assert updated.bars[0].roman_numeral == "VImaj7"
    rekeyed = store.update_song_key(song_id, "C major")
    assert rekeyed.bars[0].roman_numeral == "IVmaj7"

    # Projects CRUD & linking
    proj = store.create_project(name="EP Acústico", goal="Sonido cálido", target_key="A minor")
    store.update_song_meta(song_id, project_id=proj.project_id, update_project=True)
    ctx = store.build_composition_context(project_id=proj.project_id, include_own_songs=True)
    assert ctx is not None
    assert ctx["project"]["name"] == "EP Acústico"

    # Persistent chat history
    store.append_chat_turn(f"song:{song_id}", "¿Qué grado es?", "Es IVmaj7 en Do mayor.")
    hist = store.get_chat_history(f"song:{song_id}")
    assert len(hist) == 2
    assert hist[0]["role"] == "user"
    assert hist[1]["content"] == "Es IVmaj7 en Do mayor."

    # Deleting song also clears its chat history
    assert store.delete_song(song_id) is True
    assert store.get_chat_history(f"song:{song_id}") == []
    assert store.delete_project(proj.project_id) is True


def test_projects_sse_and_persistent_chat_api(tmp_path: Path) -> None:
    store = SongStore(root_dir=tmp_path / "web_songs")
    analysis = _make_analysis()
    store.save_analysis(analysis)
    store.set_status(
        JobStatus(
            song_id=analysis.song_id,
            filename=analysis.filename,
            status="ready",
            progress="Listo",
            progress_pct=100,
            stage="done",
            category="own",
        )
    )

    app = create_app(store=store, tutor=_FakeStreamingTutor())  # type: ignore[arg-type]
    client = TestClient(app)

    # Projects CRUD
    res_create = client.post(
        "/api/v1/projects",
        json={"name": "Disco 2027", "description": "Indie", "goal": "Progresiones modales"},
    )
    assert res_create.status_code == 201
    proj_id = res_create.json()["project_id"]

    res_list = client.get("/api/v1/projects")
    assert res_list.status_code == 200
    assert any(p["project_id"] == proj_id for p in res_list.json())

    res_patch = client.patch(f"/api/v1/projects/{proj_id}", json={"target_key": "D minor"})
    assert res_patch.status_code == 200
    assert res_patch.json()["target_key"] == "D minor"

    # SSE stream for song chat + automatic history persistence
    res_stream = client.post(
        f"/api/v1/songs/{analysis.song_id}/chat/stream",
        json={"question": "Explícame el primer acorde"},
    )
    assert res_stream.status_code == 200
    events = [
        json.loads(line.removeprefix("data: "))
        for line in res_stream.text.splitlines()
        if line.startswith("data: ")
    ]
    deltas = [e["text"] for e in events if e.get("type") == "delta"]
    assert "".join(deltas) == "Acorde Am en contexto."
    assert any(e.get("type") == "done" for e in events)

    # Verify history was persisted
    res_hist = client.get(f"/api/v1/songs/{analysis.song_id}/chat/history")
    assert res_hist.status_code == 200
    msgs = res_hist.json()["messages"]
    assert len(msgs) == 2
    assert msgs[0] == ChatMessage(role="user", content="Explícame el primer acorde").model_dump()
    assert msgs[1]["content"] == "Acorde Am en contexto."

    # SSE stream for general project chat + persistence + delete
    res_gen_stream = client.post(
        "/api/v1/chat/stream",
        json={"question": "Dame una progresión", "project_id": proj_id},
    )
    assert res_gen_stream.status_code == 200
    res_proj_hist = client.get(f"/api/v1/chat/history?project_id={proj_id}")
    assert res_proj_hist.status_code == 200
    assert res_proj_hist.json()["messages"][1]["content"] == "Prueba Am - F - C - G"

    assert client.delete(f"/api/v1/chat/history?project_id={proj_id}").status_code == 204
    assert client.get(f"/api/v1/chat/history?project_id={proj_id}").json()["messages"] == []

    assert client.delete(f"/api/v1/projects/{proj_id}").status_code == 204

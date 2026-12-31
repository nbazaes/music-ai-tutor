"""Tests for encrypted settings store, multi-provider LLM tutor, and settings API endpoints."""

from __future__ import annotations

import json
import os
import stat
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from music_tutor.pipeline.runner import _profile_models, resolve_device
from music_tutor.server import create_app
from music_tutor.settings import SettingsStore, SettingsUpdate
from music_tutor.storage import SongStore
from music_tutor.tutor import ChatMessage, MultiProviderMusicTutor, TutorAPIError
from tests.test_tutor import _sample_analysis


class _FakeHttpResponse:
    def __init__(self, status_code: int, payload: dict[str, Any]) -> None:
        self.status_code = status_code
        self._payload = payload
        self.text = json.dumps(payload)

    def json(self) -> dict[str, Any]:
        return self._payload


class _FakeHttpClient:
    def __init__(self, response: _FakeHttpResponse) -> None:
        self.response = response
        self.calls: list[dict[str, Any]] = []

    def post(self, url: str, *, headers: dict[str, str], json: dict[str, Any], timeout: float) -> _FakeHttpResponse:
        self.calls.append({"url": url, "headers": headers, "json": json, "timeout": timeout})
        return self.response


def test_settings_encrypts_api_keys_at_rest_and_never_exposes_plaintext(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("MUSIC_TUTOR_SECRET_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)

    store = SettingsStore(root_dir=tmp_path)
    secret_openai = "sk-proj-super-secret-openai-99887766"
    secret_claude = "sk-ant-api03-super-secret-claude-1122"

    pub1 = store.update_settings(
        SettingsUpdate(
            analysis_profile="fast",
            device="cuda",
            llm_provider="openai",
            llm_model="gpt-4o-mini",
            api_key=secret_openai,
        )
    )
    assert pub1.analysis_profile == "fast"
    assert pub1.device == "cuda"
    assert pub1.llm_provider == "openai"
    assert pub1.llm_model == "gpt-4o-mini"

    # Raw secret must NEVER appear in PublicSettings JSON or on-disk settings.json
    pub_json = pub1.model_dump_json()
    assert secret_openai not in pub_json
    disk_text = (tmp_path / "settings.json").read_text(encoding="utf-8")
    assert secret_openai not in disk_text

    # File permissions must be owner-only (0600) on POSIX
    if os.name == "posix":
        assert stat.S_IMODE((tmp_path / ".secret.key").stat().st_mode) == 0o600
        assert stat.S_IMODE((tmp_path / "settings.json").stat().st_mode) == 0o600

    # Decrypting internally returns exact key
    assert store.get_api_key("openai") == secret_openai

    # Storing a second provider key keeps the first intact
    pub2 = store.update_settings(
        SettingsUpdate(
            llm_provider="anthropic",
            api_key=secret_claude,
        )
    )
    assert secret_claude not in pub2.model_dump_json()
    assert store.get_api_key("anthropic") == secret_claude
    assert store.get_api_key("openai") == secret_openai

    # Clearing anthropic key removes only anthropic
    pub3 = store.update_settings(
        SettingsUpdate(api_key_provider="anthropic", clear_api_key=True)
    )
    anth_info = next(p for p in pub3.providers if p.id == "anthropic")
    oai_info = next(p for p in pub3.providers if p.id == "openai")
    assert anth_info.has_api_key is False
    assert anth_info.key_source == "none"
    assert oai_info.has_api_key is True
    assert oai_info.key_source == "stored"


def test_settings_api_endpoints_and_health(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)

    app = create_app(
        store=SongStore(root_dir=tmp_path / "web_songs"),
        settings_store=SettingsStore(root_dir=tmp_path),
        cache_root=tmp_path,
    )
    client = TestClient(app)

    r_get = client.get("/api/v1/settings")
    assert r_get.status_code == 200
    assert r_get.json()["analysis_profile"] == "max"

    secret_ds = "sk-deepseek-secret-abcdef123456"
    r_put = client.put(
        "/api/v1/settings",
        json={
            "analysis_profile": "fast",
            "device": "cpu",
            "llm_provider": "deepseek",
            "llm_model": "deepseek-chat",
            "api_key": secret_ds,
        },
    )
    assert r_put.status_code == 200
    assert secret_ds not in r_put.text
    body = r_put.json()
    assert body["analysis_profile"] == "fast"
    assert body["llm_provider"] == "deepseek"
    ds = next(p for p in body["providers"] if p["id"] == "deepseek")
    assert ds["has_api_key"] is True
    assert ds["key_source"] == "stored"
    assert ds["key_hint"] == "sk-d…3456"

    health = client.get("/api/v1/health")
    assert health.status_code == 200
    h = health.json()
    assert h["provider"] == "deepseek"
    assert h["model"] == "deepseek-chat"
    assert h["llm_configured"] is True
    assert h["analysis_profile"] == "fast"


def test_multi_provider_tutor_anthropic_and_openrouter() -> None:
    analysis = _sample_analysis()
    history = [
        ChatMessage(role="user", content="¿Cuál es la tonalidad?"),
        ChatMessage(role="model", content="Mi menor."),
    ]

    # 1. Anthropic / Claude
    fake_anth = _FakeHttpClient(
        _FakeHttpResponse(200, {"content": [{"type": "text", "text": "Em es la tónica (i)."}]})
    )
    claude_tutor = MultiProviderMusicTutor(
        provider="anthropic",
        model="claude-sonnet-4-20250514",
        api_key="sk-ant-test",
        http_client=fake_anth,
    )
    resp_c = claude_tutor.ask(analysis, "Explica el compás 1", start_bar=1, end_bar=1, history=history)
    assert resp_c.provider == "anthropic"
    assert resp_c.answer == "Em es la tónica (i)."
    assert fake_anth.calls[0]["url"].endswith("/v1/messages")
    assert fake_anth.calls[0]["headers"]["x-api-key"] == "sk-ant-test"
    assert fake_anth.calls[0]["json"]["messages"][1]["role"] == "assistant"

    # 2. OpenRouter (OpenAI-compatible)
    fake_or = _FakeHttpClient(
        _FakeHttpResponse(200, {"choices": [{"message": {"content": "Progresión sugerida: Em - C - G - B7."}}]})
    )
    or_tutor = MultiProviderMusicTutor(
        provider="openrouter",
        model="anthropic/claude-sonnet-4",
        api_key="sk-or-test",
        http_client=fake_or,
    )
    resp_or = or_tutor.ask(analysis, "Dame una progresión nueva")
    assert resp_or.provider == "openrouter"
    assert "Em - C - G - B7" in resp_or.answer
    assert fake_or.calls[0]["url"] == "https://openrouter.ai/api/v1/chat/completions"
    assert fake_or.calls[0]["headers"]["Authorization"] == "Bearer sk-or-test"
    assert "HTTP-Referer" in fake_or.calls[0]["headers"]

    # 3. Friendly 401 error
    fake_err = _FakeHttpClient(_FakeHttpResponse(401, {"error": {"message": "Invalid key"}}))
    bad_tutor = MultiProviderMusicTutor(
        provider="openai",
        model="gpt-4o-mini",
        api_key="sk-bad",
        http_client=fake_err,
    )
    with pytest.raises(TutorAPIError) as exc_info:
        bad_tutor.ask(analysis, "Hola")
    assert exc_info.value.status_code == 401


def test_pipeline_profile_models_and_device_resolution() -> None:
    assert _profile_models("fast") == ("mdx_q", 0.1, "harmonix-fold0")
    assert _profile_models("max") == ("htdemucs", None, "harmonix-all")
    assert resolve_device("cpu") == "cpu"
    assert resolve_device("auto") in ("cpu", "cuda")

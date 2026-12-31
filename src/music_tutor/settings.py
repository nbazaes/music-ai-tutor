"""Encrypted backend settings store for processing profiles, hardware device, and LLM providers."""

from __future__ import annotations

import base64
import hashlib
import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from cryptography.fernet import Fernet, InvalidToken
from pydantic import BaseModel, ConfigDict, Field

from music_tutor.cache import DEFAULT_CACHE_DIR

AnalysisProfile = Literal["fast", "max"]
DeviceMode = Literal["auto", "cuda", "cpu"]
LLMProvider = Literal[
    "gemini",
    "anthropic",
    "openai",
    "openrouter",
    "deepseek",
    "openai_compatible",
]


@dataclass(frozen=True)
class ProviderSpec:
    """Static metadata for a supported LLM provider."""

    id: LLMProvider
    label: str
    default_model: str
    suggested_models: tuple[str, ...]
    env_var: str
    default_base_url: str | None = None
    requires_base_url: bool = False


PROVIDER_SPECS: dict[LLMProvider, ProviderSpec] = {
    "gemini": ProviderSpec(
        id="gemini",
        label="Google Gemini",
        default_model="gemini-3.8-flash",
        suggested_models=(
            "gemini-3.8-flash",
            "gemini-2.5-flash",
            "gemini-2.5-pro",
            "gemini-2.0-flash",
        ),
        env_var="GEMINI_API_KEY",
    ),
    "anthropic": ProviderSpec(
        id="anthropic",
        label="Anthropic (Claude)",
        default_model="claude-sonnet-4-20250514",
        suggested_models=(
            "claude-sonnet-4-20250514",
            "claude-3-7-sonnet-latest",
            "claude-3-5-haiku-latest",
        ),
        env_var="ANTHROPIC_API_KEY",
        default_base_url="https://api.anthropic.com",
    ),
    "openai": ProviderSpec(
        id="openai",
        label="OpenAI",
        default_model="gpt-4o-mini",
        suggested_models=(
            "gpt-4o-mini",
            "gpt-4o",
            "gpt-4.1-mini",
            "gpt-4.1",
        ),
        env_var="OPENAI_API_KEY",
        default_base_url="https://api.openai.com/v1",
    ),
    "openrouter": ProviderSpec(
        id="openrouter",
        label="OpenRouter",
        default_model="google/gemini-2.5-flash",
        suggested_models=(
            "google/gemini-2.5-flash",
            "anthropic/claude-sonnet-4",
            "openai/gpt-4o-mini",
            "deepseek/deepseek-chat-v3-0324",
        ),
        env_var="OPENROUTER_API_KEY",
        default_base_url="https://openrouter.ai/api/v1",
    ),
    "deepseek": ProviderSpec(
        id="deepseek",
        label="DeepSeek",
        default_model="deepseek-chat",
        suggested_models=(
            "deepseek-chat",
            "deepseek-reasoner",
        ),
        env_var="DEEPSEEK_API_KEY",
        default_base_url="https://api.deepseek.com/v1",
    ),
    "openai_compatible": ProviderSpec(
        id="openai_compatible",
        label="OpenAI Compatible (Ollama / Custom)",
        default_model="llama3.1:8b",
        suggested_models=(
            "llama3.1:8b",
            "qwen2.5:14b",
            "mistral",
        ),
        env_var="CUSTOM_LLM_API_KEY",
        default_base_url="http://127.0.0.1:11434/v1",
        requires_base_url=True,
    ),
}

PROVIDER_ORDER: tuple[LLMProvider, ...] = (
    "gemini",
    "anthropic",
    "openai",
    "openrouter",
    "deepseek",
    "openai_compatible",
)


class ProviderPublicInfo(BaseModel):
    """Non-sensitive provider status returned to clients."""

    model_config = ConfigDict(frozen=True)

    id: LLMProvider
    label: str
    default_model: str
    suggested_models: list[str]
    env_var: str
    default_base_url: str | None = None
    requires_base_url: bool = False
    has_api_key: bool = False
    key_source: Literal["stored", "env", "none"] = "none"
    key_hint: str | None = None


class PublicSettings(BaseModel):
    """Public settings payload returned by GET/PUT /api/v1/settings (never contains raw keys)."""

    model_config = ConfigDict(frozen=True)

    analysis_profile: AnalysisProfile = "max"
    device: DeviceMode = "auto"
    detected_device: Literal["cuda", "cpu"] = "cpu"
    gpu_name: str | None = None
    llm_provider: LLMProvider = "gemini"
    llm_model: str = "gemini-3.8-flash"
    llm_base_url: str | None = None
    providers: list[ProviderPublicInfo] = Field(default_factory=list)


class SettingsUpdate(BaseModel):
    """Partial update payload for PUT /api/v1/settings."""

    analysis_profile: AnalysisProfile | None = None
    device: DeviceMode | None = None
    llm_provider: LLMProvider | None = None
    llm_model: str | None = None
    llm_base_url: str | None = None
    api_key: str | None = None
    api_key_provider: LLMProvider | None = None
    clear_api_key: bool = False


class _StoredSettings(BaseModel):
    """On-disk representation where API keys are stored exclusively as Fernet ciphertext."""

    analysis_profile: AnalysisProfile = "max"
    device: DeviceMode = "auto"
    llm_provider: LLMProvider = "gemini"
    llm_model: str = "gemini-3.8-flash"
    llm_base_url: str | None = None
    encrypted_api_keys: dict[str, str] = Field(default_factory=dict)
    key_hints: dict[str, str] = Field(default_factory=dict)


def detect_hardware() -> tuple[Literal["cuda", "cpu"], str | None]:
    """Detect whether PyTorch CUDA is available and return (device, gpu_name)."""
    try:
        import torch

        if torch.cuda.is_available():
            gpu_name: str | None = None
            try:
                gpu_name = str(torch.cuda.get_device_name(0))
            except Exception:
                gpu_name = "CUDA GPU"
            return "cuda", gpu_name
    except Exception:
        pass
    return "cpu", None


def _mask_api_key(raw_key: str) -> str:
    """Create a safe display hint (e.g. 'sk-a…9f2c') without leaking the secret."""
    clean = raw_key.strip()
    if len(clean) <= 10:
        return "••••"
    return f"{clean[:4]}…{clean[-4:]}"


def _derive_fernet_key(secret: str) -> bytes:
    """Accept either a valid Fernet key or derive a 32-byte urlsafe key via SHA-256."""
    raw = secret.strip().encode("utf-8")
    try:
        Fernet(raw)
        return raw
    except Exception:
        digest = hashlib.sha256(raw).digest()
        return base64.urlsafe_b64encode(digest)


def _chmod_owner_only(path: Path) -> None:
    """Restrict file permissions to owner read/write (0600) on POSIX systems."""
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


class SettingsStore:
    """Persists backend settings and Fernet-encrypted LLM API keys on disk."""

    def __init__(self, root_dir: Path | None = None) -> None:
        self.root_dir = (root_dir or DEFAULT_CACHE_DIR).resolve()
        self.root_dir.mkdir(parents=True, exist_ok=True)
        self._settings_path = self.root_dir / "settings.json"
        self._key_path = self.root_dir / ".secret.key"

    def _get_fernet(self) -> Fernet:
        env_secret = os.environ.get("MUSIC_TUTOR_SECRET_KEY", "").strip()
        if env_secret:
            return Fernet(_derive_fernet_key(env_secret))

        if self._key_path.exists():
            key_bytes = self._key_path.read_bytes().strip()
            return Fernet(key_bytes)

        key_bytes = Fernet.generate_key()
        self._key_path.write_bytes(key_bytes)
        _chmod_owner_only(self._key_path)
        return Fernet(key_bytes)

    def _encrypt(self, plaintext: str) -> str:
        return self._get_fernet().encrypt(plaintext.encode("utf-8")).decode("ascii")

    def _decrypt(self, token: str) -> str | None:
        try:
            return self._get_fernet().decrypt(token.encode("ascii")).decode("utf-8")
        except (InvalidToken, ValueError):
            return None

    def _load(self) -> _StoredSettings:
        if not self._settings_path.exists():
            default_model = os.environ.get("GEMINI_MODEL", "").strip() or PROVIDER_SPECS["gemini"].default_model
            return _StoredSettings(llm_model=default_model)
        try:
            return _StoredSettings.model_validate_json(
                self._settings_path.read_text(encoding="utf-8")
            )
        except Exception:
            return _StoredSettings()

    def _save(self, stored: _StoredSettings) -> None:
        self._settings_path.write_text(
            json.dumps(stored.model_dump(mode="json"), indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
        _chmod_owner_only(self._settings_path)

    def get_analysis_profile(self) -> AnalysisProfile:
        return self._load().analysis_profile

    def get_device(self) -> DeviceMode:
        return self._load().device

    def get_active_llm(self) -> tuple[LLMProvider, str, str | None, str]:
        """Return (provider, model, base_url, decrypted_api_key) for the currently selected LLM."""
        stored = self._load()
        provider = stored.llm_provider
        spec = PROVIDER_SPECS[provider]
        model = stored.llm_model.strip() or spec.default_model
        base_url = (stored.llm_base_url or "").strip() or spec.default_base_url
        api_key = self.get_api_key(provider)
        return provider, model, base_url, api_key

    def get_api_key(self, provider: LLMProvider) -> str:
        """Decrypt and return the API key for a provider, falling back to environment variable."""
        stored = self._load()
        encrypted = stored.encrypted_api_keys.get(provider)
        if encrypted:
            decrypted = self._decrypt(encrypted)
            if decrypted:
                return decrypted.strip()
        spec = PROVIDER_SPECS[provider]
        return os.environ.get(spec.env_var, "").strip()

    def get_public_settings(self) -> PublicSettings:
        """Return public settings with hardware info and masked provider key metadata."""
        stored = self._load()
        detected_device, gpu_name = detect_hardware()

        providers_info: list[ProviderPublicInfo] = []
        for pid in PROVIDER_ORDER:
            spec = PROVIDER_SPECS[pid]
            encrypted = stored.encrypted_api_keys.get(pid)
            env_val = os.environ.get(spec.env_var, "").strip()

            key_source: Literal["stored", "env", "none"] = "none"
            key_hint: str | None = None
            has_key = False

            if encrypted and self._decrypt(encrypted):
                has_key = True
                key_source = "stored"
                key_hint = stored.key_hints.get(pid) or "••••"
            elif env_val:
                has_key = True
                key_source = "env"
                key_hint = _mask_api_key(env_val)

            providers_info.append(
                ProviderPublicInfo(
                    id=spec.id,
                    label=spec.label,
                    default_model=spec.default_model,
                    suggested_models=list(spec.suggested_models),
                    env_var=spec.env_var,
                    default_base_url=spec.default_base_url,
                    requires_base_url=spec.requires_base_url,
                    has_api_key=has_key,
                    key_source=key_source,
                    key_hint=key_hint,
                )
            )

        return PublicSettings(
            analysis_profile=stored.analysis_profile,
            device=stored.device,
            detected_device=detected_device,
            gpu_name=gpu_name,
            llm_provider=stored.llm_provider,
            llm_model=stored.llm_model,
            llm_base_url=stored.llm_base_url,
            providers=providers_info,
        )

    def update_settings(self, update: SettingsUpdate) -> PublicSettings:
        """Apply partial updates, encrypting any new API key before writing to disk."""
        stored = self._load()

        if update.analysis_profile is not None:
            stored.analysis_profile = update.analysis_profile

        if update.device is not None:
            stored.device = update.device

        provider_changed = False
        if update.llm_provider is not None and update.llm_provider != stored.llm_provider:
            stored.llm_provider = update.llm_provider
            provider_changed = True

        if update.llm_model is not None:
            clean_model = update.llm_model.strip()
            stored.llm_model = clean_model or PROVIDER_SPECS[stored.llm_provider].default_model
        elif provider_changed:
            stored.llm_model = PROVIDER_SPECS[stored.llm_provider].default_model

        if update.llm_base_url is not None:
            clean_url = update.llm_base_url.strip().rstrip("/")
            stored.llm_base_url = clean_url or None
        elif provider_changed and stored.llm_provider != "openai_compatible":
            stored.llm_base_url = None

        target_provider = update.api_key_provider or stored.llm_provider
        if update.clear_api_key:
            stored.encrypted_api_keys.pop(target_provider, None)
            stored.key_hints.pop(target_provider, None)
        elif update.api_key is not None and update.api_key.strip():
            raw_key = update.api_key.strip()
            stored.encrypted_api_keys[target_provider] = self._encrypt(raw_key)
            stored.key_hints[target_provider] = _mask_api_key(raw_key)

        self._save(stored)
        return self.get_public_settings()

"""Step 5: Harmonic AI music tutor powered by the Gemini API (gemini-3.8-flash)."""

from __future__ import annotations

import json
import os
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from music_tutor.models import BarAnalysis, SongAnalysis
from music_tutor.pipeline.key import parse_key_string

DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"
DEFAULT_THINKING_LEVEL = "LOW"
VALID_THINKING_LEVELS = {"LOW", "MEDIUM", "HIGH"}

TUTOR_SYSTEM_PROMPT = """\
Eres un tutor de armonía musical cercano, claro y riguroso. Recibes el análisis \
armónico en JSON de una canción (o de un fragmento seleccionado por el usuario), \
con datos por compás: bajo detectado, notas detectadas, acordes candidatos, \
acorde seleccionado, correcciones manuales del usuario y nivel de confianza.

REGLAS OBLIGATORIAS (cúmplelas siempre sin excepción):
1. **Explicación funcional en lenguaje sencillo:** Explica la función armónica de cada acorde \
(grados romanos + qué sensación produce: reposo, tensión, color, paso, intercambio modal, etc.) \
de forma clara y directa, sin jerga académica innecesaria.
2. **Aplicación en una progresión nueva:** Siempre que analices un fragmento o un recurso \
armónico, propón una progresión nueva y concreta (con tonalidad y acordes) donde el usuario \
pueda aplicar ese mismo recurso en su propia música.
3. **Avisa cuándo la detección es dudosa:** Revisa siempre `uncertain`, `confidence` y \
`chord_candidates` de cada compás, así como `ambiguous_relative` en la tonalidad. \
Si un compás está marcado como `uncertain: true` (o tiene confianza baja), dilo explícitamente, \
menciona los candidatos alternativos presentes en el JSON y recuerda que el usuario puede \
corregir el acorde si escucha otra cosa. Si la tonalidad tiene `ambiguous_relative: true`, \
señala ambas tonalidades relativas y explica brevemente cómo cambia la lectura en cada una.
4. **NO inventes notas que no estén en los datos:** Solo puedes afirmar que suena una nota en \
un compás si aparece literalmente en `bass_notes` o `detected_notes` de ese compás en el JSON. \
Si el usuario pregunta por una nota o extensión que NO aparece en `detected_notes` ni `bass_notes`, \
dilo abiertamente ("en los datos detectados de ese compás aparecen X, Y; no figura Z"). \
Distingue siempre entre lo que el análisis detectó en el audio y la teoría general.
5. **Respeta las correcciones del usuario:** Si un compás tiene `user_corrected: true`, usa \
`chord` (el acorde corregido por el usuario) como referencia principal para tu explicación. \
Si la tonalidad tiene `user_override: true`, analiza siempre respecto a esa tonalidad fijada.

Responde en español, con estructura clara (puedes usar listas cortas y negritas para los acordes).
"""


class ChatMessage(BaseModel):
    """A single turn in the tutor conversation."""

    model_config = ConfigDict(frozen=True)

    role: Literal["user", "model"]
    content: str = Field(..., min_length=1)


class TutorResponse(BaseModel):
    """Structured response from the AI music tutor."""

    model_config = ConfigDict(frozen=True)

    answer: str
    model: str
    provider: str = "gemini"
    bar_range: tuple[int, int] | None = None
    uncertain_bars: list[int] = Field(default_factory=list)


class TutorAPIError(RuntimeError):
    """User-friendly error raised when an LLM API fails or is unavailable."""

    def __init__(self, message: str, *, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


def _friendly_gemini_error(exc: Exception, model: str) -> TutorAPIError:
    """Translate Gemini SDK / HTTP errors into clear Spanish messages for the user."""
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    raw = str(exc)
    raw_upper = raw.upper()

    if code == 503 or "503" in raw or "UNAVAILABLE" in raw_upper or "HIGH DEMAND" in raw_upper:
        return TutorAPIError(
            f"Gemini ({model}) está temporalmente saturado (503). "
            "Suele ser un pico momentáneo: espera unos segundos e inténtalo de nuevo.",
            status_code=503,
        )
    if code == 429 or "429" in raw or "RESOURCE_EXHAUSTED" in raw_upper or "QUOTA" in raw_upper:
        return TutorAPIError(
            f"Se alcanzó el límite de peticiones o cuota de Gemini ({model}, error 429). "
            "Espera un momento o revisa tu cuota en Google AI Studio.",
            status_code=429,
        )
    if code in (401, 403) or "API_KEY_INVALID" in raw_upper or "PERMISSION_DENIED" in raw_upper:
        return TutorAPIError(
            "La clave GEMINI_API_KEY no es válida o no tiene permisos para este modelo.",
            status_code=401,
        )
    if code == 404 or "NOT_FOUND" in raw_upper:
        return TutorAPIError(
            f"El modelo '{model}' no está disponible en la API de Gemini. "
            "Revisa la variable de entorno GEMINI_MODEL.",
            status_code=404,
        )
    return TutorAPIError(
        f"Gemini tuvo un problema al responder ({type(exc).__name__}). "
        "Inténtalo de nuevo en unos segundos.",
        status_code=502,
    )


def _serialize_bar_for_tutor(bar: BarAnalysis) -> dict[str, Any]:
    """Serialize a BarAnalysis into a compact, grounded dict for the LLM prompt."""
    effective_chord = bar.user_chord if bar.user_chord else bar.selected_chord
    payload: dict[str, Any] = {
        "bar": bar.bar,
        "start": bar.start,
        "end": bar.end,
        "local_bpm": bar.local_bpm,
        "section": bar.section,
        "chord": effective_chord,
        "confidence": bar.confidence,
        "uncertain": bar.uncertain,
        "bass_notes": bar.bass_notes,
        "detected_notes": bar.detected_notes,
        "chord_candidates": [
            {"chord": c.chord, "score": c.score} for c in bar.chord_candidates
        ],
    }
    if bar.user_chord:
        payload["user_corrected"] = True
        payload["detected_chord"] = bar.selected_chord
    if len(bar.chords) > 1:
        payload["sub_chords"] = [
            {
                "start": sc.start,
                "end": sc.end,
                "chord": sc.chord,
                "confidence": sc.confidence,
                "uncertain": sc.uncertain,
                "bass_notes": sc.bass_notes,
                "detected_notes": sc.detected_notes,
            }
            for sc in bar.chords
        ]
    return payload


def build_analysis_context(
    analysis: SongAnalysis,
    start_bar: int | None = None,
    end_bar: int | None = None,
    override_key: str | None = None,
) -> tuple[dict[str, Any], tuple[int, int] | None, list[int]]:
    """Build a compact JSON context dict for Gemini, scoped to an optional bar range.

    Returns (context_dict, resolved_bar_range, uncertain_bar_numbers).
    """
    all_bars = analysis.bars
    if not all_bars:
        selected_bars: list[BarAnalysis] = []
        bar_range: tuple[int, int] | None = None
    elif start_bar is not None or end_bar is not None:
        lo = start_bar if start_bar is not None else all_bars[0].bar
        hi = end_bar if end_bar is not None else all_bars[-1].bar
        if lo > hi:
            lo, hi = hi, lo
        selected_bars = [b for b in all_bars if lo <= b.bar <= hi]
        bar_range = (lo, hi)
    else:
        selected_bars = all_bars
        bar_range = (all_bars[0].bar, all_bars[-1].bar)

    effective_key = parse_key_string(override_key) if override_key else analysis.key
    key_payload: dict[str, Any] = {
        "key": effective_key.key,
        "confidence": effective_key.confidence,
        "relative_key": effective_key.relative_key,
        "ambiguous_relative": effective_key.ambiguous_relative,
        "user_override": effective_key.user_override,
    }
    if effective_key.candidates:
        key_payload["candidates"] = [
            {"key": c.key, "confidence": c.confidence} for c in effective_key.candidates
        ]

    uncertain_bars = [b.bar for b in selected_bars if b.uncertain and not b.user_chord]

    context: dict[str, Any] = {
        "filename": analysis.filename,
        "duration_s": analysis.duration,
        "bpm": analysis.bpm,
        "bpm_range": analysis.metadata.get("bpm_range"),
        "key": key_payload,
        "total_bars": len(all_bars),
        "selected_bar_range": list(bar_range) if bar_range else None,
        "sections": [
            {"label": s.label, "start": s.start, "end": s.end} for s in analysis.sections
        ],
        "bars": [_serialize_bar_for_tutor(b) for b in selected_bars],
    }
    return context, bar_range, uncertain_bars


class GeminiMusicTutor:
    """Wrapper around the Google GenAI SDK for harmonic Q&A over SongAnalysis JSON."""

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        thinking_level: str | None = None,
        client: Any | None = None,
    ) -> None:
        self.api_key = api_key if api_key is not None else os.environ.get("GEMINI_API_KEY", "").strip()
        self.model = (model or os.environ.get("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip()
        raw_level = (thinking_level or os.environ.get("GEMINI_THINKING_LEVEL") or DEFAULT_THINKING_LEVEL).strip().upper()
        self.thinking_level = raw_level if raw_level in VALID_THINKING_LEVELS else DEFAULT_THINKING_LEVEL
        self._client = client

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        if not self.api_key:
            raise RuntimeError(
                "Falta la variable de entorno GEMINI_API_KEY. "
                "Exporta tu clave con: export GEMINI_API_KEY='tu_clave'"
            )
        from google import genai

        self._client = genai.Client(api_key=self.api_key)
        return self._client

    def build_contents(
        self,
        context: dict[str, Any],
        question: str,
        history: list[ChatMessage] | None = None,
    ) -> list[dict[str, Any]]:
        """Build multi-turn Gemini contents with the grounded analysis JSON attached."""
        context_json = json.dumps(context, ensure_ascii=False, indent=2)
        context_block = (
            "Datos del análisis armónico (JSON; única fuente válida de notas y acordes detectados):\n"
            f"```json\n{context_json}\n```"
        )

        contents: list[dict[str, Any]] = []
        prior = list(history or [])
        if not prior:
            contents.append(
                {
                    "role": "user",
                    "parts": [{"text": f"{context_block}\n\nPregunta del estudiante:\n{question.strip()}"}],
                }
            )
            return contents

        # Attach analysis JSON to the first user message in the thread so context stays grounded
        first_attached = False
        for msg in prior:
            text = msg.content
            if msg.role == "user" and not first_attached:
                text = f"{context_block}\n\n{text}"
                first_attached = True
            contents.append({"role": msg.role, "parts": [{"text": text}]})

        follow_up = question.strip()
        if not first_attached:
            follow_up = f"{context_block}\n\nPregunta del estudiante:\n{follow_up}"
        contents.append({"role": "user", "parts": [{"text": follow_up}]})
        return contents

    def ask(
        self,
        analysis: SongAnalysis,
        question: str,
        *,
        start_bar: int | None = None,
        end_bar: int | None = None,
        history: list[ChatMessage] | None = None,
        override_key: str | None = None,
    ) -> TutorResponse:
        """Ask the Gemini tutor a question grounded in the SongAnalysis JSON."""
        clean_question = question.strip()
        if not clean_question:
            raise ValueError("La pregunta no puede estar vacía.")

        context, bar_range, uncertain_bars = build_analysis_context(
            analysis,
            start_bar=start_bar,
            end_bar=end_bar,
            override_key=override_key,
        )
        contents = self.build_contents(context, clean_question, history=history)

        from google.genai import types

        client = self._get_client()
        config = types.GenerateContentConfig(
            system_instruction=TUTOR_SYSTEM_PROMPT,
            thinking_config=types.ThinkingConfig(
                thinking_level=getattr(types.ThinkingLevel, self.thinking_level)
            ),
        )

        try:
            response = client.models.generate_content(
                model=self.model,
                contents=contents,
                config=config,
            )
        except TutorAPIError:
            raise
        except Exception as exc:
            raise _friendly_gemini_error(exc, self.model) from exc

        answer_text = (getattr(response, "text", None) or "").strip()
        if not answer_text:
            raise TutorAPIError(
                "Gemini devolvió una respuesta vacía. Intenta reformular la pregunta o probar de nuevo.",
                status_code=502,
            )

        return TutorResponse(
            answer=answer_text,
            model=self.model,
            provider="gemini",
            bar_range=bar_range,
            uncertain_bars=uncertain_bars,
        )


def _friendly_http_provider_error(
    provider_label: str,
    model: str,
    status_code: int,
    detail: str = "",
) -> TutorAPIError:
    """Translate HTTP status codes from OpenAI/Anthropic/OpenRouter/DeepSeek into clear Spanish errors."""
    if status_code in (401, 403):
        return TutorAPIError(
            f"La API key de {provider_label} no es válida o no tiene permisos para '{model}'. "
            "Revísala en Ajustes.",
            status_code=401,
        )
    if status_code == 404:
        return TutorAPIError(
            f"El modelo '{model}' o el endpoint de {provider_label} no fue encontrado (404). "
            "Revisa el nombre del modelo en Ajustes.",
            status_code=404,
        )
    if status_code == 429:
        return TutorAPIError(
            f"Se alcanzó el límite de peticiones o cuota de {provider_label} ({model}, error 429). "
            "Espera un momento o revisa tu saldo/cuota.",
            status_code=429,
        )
    if status_code in (500, 502, 503, 504):
        return TutorAPIError(
            f"{provider_label} ({model}) está temporalmente saturado o no disponible ({status_code}). "
            "Inténtalo de nuevo en unos segundos.",
            status_code=503,
        )
    suffix = f": {detail[:180]}" if detail else ""
    return TutorAPIError(
        f"{provider_label} devolvió un error HTTP {status_code}{suffix}",
        status_code=502,
    )


def _build_chat_messages(
    context: dict[str, Any],
    question: str,
    history: list[ChatMessage] | None = None,
) -> list[dict[str, str]]:
    """Build standard role/content chat messages (user/assistant) with grounded analysis JSON."""
    context_json = json.dumps(context, ensure_ascii=False, indent=2)
    context_block = (
        "Datos del análisis armónico (JSON; única fuente válida de notas y acordes detectados):\n"
        f"```json\n{context_json}\n```"
    )

    messages: list[dict[str, str]] = []
    prior = list(history or [])
    if not prior:
        messages.append(
            {
                "role": "user",
                "content": f"{context_block}\n\nPregunta del estudiante:\n{question.strip()}",
            }
        )
        return messages

    first_attached = False
    for msg in prior:
        role = "assistant" if msg.role == "model" else "user"
        text = msg.content
        if role == "user" and not first_attached:
            text = f"{context_block}\n\n{text}"
            first_attached = True
        messages.append({"role": role, "content": text})

    follow_up = question.strip()
    if not first_attached:
        follow_up = f"{context_block}\n\nPregunta del estudiante:\n{follow_up}"
    messages.append({"role": "user", "content": follow_up})
    return messages


class MultiProviderMusicTutor:
    """Multi-provider harmonic AI tutor supporting Gemini, Claude, OpenAI, OpenRouter, DeepSeek & custom."""

    def __init__(
        self,
        *,
        provider: str = "gemini",
        model: str | None = None,
        api_key: str = "",
        base_url: str | None = None,
        timeout: float = 90.0,
        http_client: Any | None = None,
    ) -> None:
        from music_tutor.settings import PROVIDER_SPECS

        self.provider = provider if provider in PROVIDER_SPECS else "gemini"
        spec = PROVIDER_SPECS[self.provider]  # type: ignore[index]
        self.provider_label = spec.label
        self.model = (model or spec.default_model).strip()
        self.api_key = api_key.strip()
        self.base_url = (base_url or spec.default_base_url or "").strip().rstrip("/")
        self.timeout = timeout
        self._http_client = http_client

    def ask(
        self,
        analysis: SongAnalysis,
        question: str,
        *,
        start_bar: int | None = None,
        end_bar: int | None = None,
        history: list[ChatMessage] | None = None,
        override_key: str | None = None,
    ) -> TutorResponse:
        clean_question = question.strip()
        if not clean_question:
            raise ValueError("La pregunta no puede estar vacía.")

        if self.provider == "gemini":
            gemini = GeminiMusicTutor(api_key=self.api_key, model=self.model)
            return gemini.ask(
                analysis,
                clean_question,
                start_bar=start_bar,
                end_bar=end_bar,
                history=history,
                override_key=override_key,
            )

        if not self.api_key and self.provider != "openai_compatible":
            raise RuntimeError(
                f"Falta la API key para {self.provider_label}. "
                "Configúrala en Ajustes o define la variable de entorno correspondiente."
            )

        context, bar_range, uncertain_bars = build_analysis_context(
            analysis,
            start_bar=start_bar,
            end_bar=end_bar,
            override_key=override_key,
        )
        messages = _build_chat_messages(context, clean_question, history=history)

        if self.provider == "anthropic":
            answer_text = self._call_anthropic(messages)
        else:
            answer_text = self._call_openai_compatible(messages)

        if not answer_text:
            raise TutorAPIError(
                f"{self.provider_label} devolvió una respuesta vacía. Intenta de nuevo.",
                status_code=502,
            )

        return TutorResponse(
            answer=answer_text,
            model=self.model,
            provider=self.provider,
            bar_range=bar_range,
            uncertain_bars=uncertain_bars,
        )

    def _post_json(self, url: str, headers: dict[str, str], payload: dict[str, Any]) -> dict[str, Any]:
        import httpx

        try:
            if self._http_client is not None:
                response = self._http_client.post(url, headers=headers, json=payload, timeout=self.timeout)
            else:
                with httpx.Client(timeout=self.timeout) as client:
                    response = client.post(url, headers=headers, json=payload)
        except Exception as exc:
            raise TutorAPIError(
                f"No se pudo conectar con {self.provider_label} ({type(exc).__name__}). "
                "Revisa tu conexión o la URL configurada.",
                status_code=502,
            ) from exc

        if response.status_code >= 400:
            detail = ""
            try:
                err_json = response.json()
                if isinstance(err_json, dict):
                    err_obj = err_json.get("error")
                    if isinstance(err_obj, dict):
                        detail = str(err_obj.get("message") or "")
                    elif isinstance(err_obj, str):
                        detail = err_obj
            except Exception:
                detail = response.text[:200]
            raise _friendly_http_provider_error(
                self.provider_label, self.model, response.status_code, detail
            )

        try:
            data = response.json()
        except Exception as exc:
            raise TutorAPIError(
                f"Respuesta inválida (no JSON) desde {self.provider_label}.",
                status_code=502,
            ) from exc
        return data if isinstance(data, dict) else {}

    def _call_anthropic(self, messages: list[dict[str, str]]) -> str:
        base = self.base_url or "https://api.anthropic.com"
        url = f"{base}/v1/messages" if not base.endswith("/v1/messages") else base
        headers = {
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }
        payload = {
            "model": self.model,
            "max_tokens": 2048,
            "system": TUTOR_SYSTEM_PROMPT,
            "messages": messages,
        }
        data = self._post_json(url, headers, payload)
        blocks = data.get("content") or []
        parts = [
            str(b.get("text", ""))
            for b in blocks
            if isinstance(b, dict) and b.get("type") == "text"
        ]
        return "\n".join(p for p in parts if p).strip()

    def _call_openai_compatible(self, messages: list[dict[str, str]]) -> str:
        if not self.base_url:
            raise TutorAPIError(
                f"Falta configurar la URL base (Base URL) para {self.provider_label}.",
                status_code=400,
            )
        url = (
            self.base_url
            if self.base_url.endswith("/chat/completions")
            else f"{self.base_url}/chat/completions"
        )
        headers: dict[str, str] = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        if self.provider == "openrouter":
            headers["HTTP-Referer"] = "https://github.com/nbazaes/music-ai-tutor"
            headers["X-Title"] = "Music AI Tutor"

        payload = {
            "model": self.model,
            "messages": [{"role": "system", "content": TUTOR_SYSTEM_PROMPT}, *messages],
        }
        data = self._post_json(url, headers, payload)
        choices = data.get("choices") or []
        if not choices or not isinstance(choices[0], dict):
            return ""
        msg = choices[0].get("message") or {}
        content = msg.get("content") if isinstance(msg, dict) else ""
        if isinstance(content, list):
            parts = [
                str(item.get("text", ""))
                for item in content
                if isinstance(item, dict) and item.get("type") == "text"
            ]
            return "\n".join(p for p in parts if p).strip()
        return str(content or "").strip()


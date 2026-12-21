from __future__ import annotations

import json
import logging
import os
import re
from dataclasses import dataclass
from typing import Any, AsyncIterator, Literal

import httpx

logger = logging.getLogger("jarvis.llm")

RouteName = Literal["fast", "default", "reasoning"]


@dataclass(frozen=True)
class RouterConfig:
    base_url: str
    api_key: str
    default_model: str
    fast_model: str | None = None
    reasoning_model: str | None = None
    timeout_seconds: float = 60.0
    max_output_tokens: int = 700

    @classmethod
    def from_env(cls) -> "RouterConfig":
        return cls(
            base_url=os.getenv("MAYSON_ROUTER_BASE_URL", "").strip().rstrip("/"),
            api_key=os.getenv("MAYSON_ROUTER_API_KEY", "").strip(),
            default_model=os.getenv("MAYSON_ROUTER_DEFAULT_MODEL", "").strip(),
            fast_model=os.getenv("MAYSON_ROUTER_FAST_MODEL", "").strip() or None,
            reasoning_model=os.getenv("MAYSON_ROUTER_REASONING_MODEL", "").strip() or None,
            timeout_seconds=float(os.getenv("MAYSON_ROUTER_TIMEOUT_SECONDS", "60")),
            max_output_tokens=max(64, min(4096, int(os.getenv("MAYSON_ROUTER_MAX_OUTPUT_TOKENS", "700")))),
        )

    @property
    def is_configured(self) -> bool:
        return bool(self.base_url and self.api_key and self.default_model)

    @property
    def chat_completions_url(self) -> str:
        # MAYSON_ROUTER_BASE_URL must include the protocol's API prefix (usually /v1).
        return f"{self.base_url}/chat/completions"


@dataclass(frozen=True)
class ModelRoute:
    name: RouteName
    model: str
    reason: str


_COMPLEX_PATTERNS = re.compile(
    r"\b(analy[sz]e|debug|architecture|design|compare|research|reason|explain in detail|"
    r"step by step|implement|refactor|review|plan|strategy|calculate|derive|code|build|"
    r"samjhao|samjha|kaise implement|kyun|farq|difference|banao|research karo)\b",
    re.IGNORECASE,
)
_SIMPLE_PATTERNS = re.compile(
    r"\b(hi|hello|hey|thanks|thank you|good morning|good night|who are you|what time|"
    r"haan|han|nahi|ok|okay|theek|shukriya)\b",
    re.IGNORECASE,
)


def select_model_route(text: str, config: RouterConfig) -> ModelRoute:
    """Select from models explicitly configured by the account owner.

    This is a small, transparent local policy, not an LLM call. If Mayson Router
    later provides a documented server-side auto alias, it can be configured as
    MAYSON_ROUTER_DEFAULT_MODEL without changing application code.
    """
    normalized = text.strip()
    words = len(normalized.split())
    if config.reasoning_model and (_COMPLEX_PATTERNS.search(normalized) or len(normalized) > 700):
        return ModelRoute("reasoning", config.reasoning_model, "Complex or long request")
    if config.fast_model and (words <= 8 or _SIMPLE_PATTERNS.search(normalized)):
        return ModelRoute("fast", config.fast_model, "Short conversational request")
    return ModelRoute("default", config.default_model, "Default model fallback")


def _extract_text_delta(payload: dict[str, Any]) -> str:
    choices = payload.get("choices")
    if not isinstance(choices, list) or not choices:
        return ""
    delta = choices[0].get("delta", {}) if isinstance(choices[0], dict) else {}
    content = delta.get("content") if isinstance(delta, dict) else None
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, dict) and isinstance(item.get("text"), str):
                parts.append(item["text"])
        return "".join(parts)
    return ""


class MaysonRouterClient:
    """Minimal OpenAI Chat Completions-compatible streaming adapter.

    The Router's exact host and model IDs are account-specific and must be copied
    from its official console/docs into environment variables. No endpoint is
    guessed or embedded in source.
    """

    def __init__(self, config: RouterConfig, transport: httpx.AsyncBaseTransport | None = None):
        self.config = config
        self.transport = transport

    async def stream_text(
        self,
        *,
        model: str,
        messages: list[dict[str, str]],
    ) -> AsyncIterator[str]:
        headers = {
            "Authorization": f"Bearer {self.config.api_key}",
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
        }
        body = {
            "model": model,
            "messages": messages,
            "stream": True,
            "max_tokens": self.config.max_output_tokens,
        }
        timeout = httpx.Timeout(self.config.timeout_seconds, connect=15.0)
        async with httpx.AsyncClient(timeout=timeout, transport=self.transport) as client:
            async with client.stream(
                "POST",
                self.config.chat_completions_url,
                headers=headers,
                json=body,
            ) as response:
                if response.is_error:
                    raw = (await response.aread()).decode("utf-8", errors="replace")
                    safe_body = raw[:800]
                    raise MaysonRouterError(
                        f"Mayson Router returned HTTP {response.status_code}: {safe_body}"
                    )

                async for line in response.aiter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        payload = json.loads(data)
                    except json.JSONDecodeError:
                        logger.debug("Ignoring non-JSON Mayson Router SSE frame")
                        continue
                    delta = _extract_text_delta(payload)
                    if delta:
                        yield delta


class MaysonRouterError(RuntimeError):
    pass


def build_system_prompt() -> str:
    return (
        "You are JARVIS, a helpful personal AI assistant. "
        "Respond naturally in the language used by the user, including Hindi or Hinglish. "
        "Be clear, direct, and conversational. At this stage you can answer questions, "
        "but you do not have connected tools, memory, or permission to control devices. "
        "Never claim to have opened apps, sent messages, changed files, browsed, or "
        "performed external actions. Explain when an action is not yet connected."
    )


def build_messages(history: list[dict[str, str]]) -> list[dict[str, str]]:
    return [{"role": "system", "content": build_system_prompt()}, *history]

from __future__ import annotations

import json

import httpx
from fastapi.testclient import TestClient

from app.llm.router import MaysonRouterClient, RouterConfig, select_model_route
from app.main import app


def test_model_router_uses_fast_model_for_short_greetings() -> None:
    config = RouterConfig(
        base_url="https://router.example/v1",
        api_key="test-key",
        default_model="general-model",
        fast_model="fast-model",
        reasoning_model="reasoning-model",
    )

    route = select_model_route("Hi Jarvis", config)

    assert route.name == "fast"
    assert route.model == "fast-model"


def test_model_router_uses_reasoning_model_for_complex_requests() -> None:
    config = RouterConfig(
        base_url="https://router.example/v1",
        api_key="test-key",
        default_model="general-model",
        fast_model="fast-model",
        reasoning_model="reasoning-model",
    )

    route = select_model_route("Design and explain the backend architecture step by step", config)

    assert route.name == "reasoning"
    assert route.model == "reasoning-model"


def test_mayson_stream_client_parses_openai_compatible_sse() -> None:
    async def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/chat/completions"
        assert request.headers["authorization"] == "Bearer test-key"
        body = json.loads(request.content)
        assert body["model"] == "test-model"
        assert body["stream"] is True
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=(
                'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n'
                'data: {"choices":[{"delta":{"content":"from JARVIS"}}]}\n\n'
                'data: [DONE]\n\n'
            ),
        )

    import asyncio

    async def run() -> list[str]:
        client = MaysonRouterClient(
            RouterConfig(
                base_url="https://router.example/v1",
                api_key="test-key",
                default_model="test-model",
            ),
            transport=httpx.MockTransport(handler),
        )
        return [
            chunk
            async for chunk in client.stream_text(
                model="test-model",
                messages=[{"role": "user", "content": "Hi"}],
            )
        ]

    assert asyncio.run(run()) == ["Hello ", "from JARVIS"]


def test_assistant_endpoint_requires_mayson_router_config(monkeypatch) -> None:
    monkeypatch.delenv("MAYSON_ROUTER_BASE_URL", raising=False)
    monkeypatch.delenv("MAYSON_ROUTER_API_KEY", raising=False)
    monkeypatch.delenv("MAYSON_ROUTER_DEFAULT_MODEL", raising=False)

    with TestClient(app) as client:
        response = client.post(
            "/api/v1/assistant/respond",
            json={"messages": [{"role": "user", "content": "Hello"}]},
        )

    assert response.status_code == 503
    assert "MAYSON_ROUTER_BASE_URL" in response.json()["detail"]


def test_assistant_endpoint_streams_response(monkeypatch) -> None:
    from app import main as main_module

    class FakeClient:
        def __init__(self, config):
            self.config = config

        async def stream_text(self, *, model, messages):
            assert model == "general-model"
            assert messages[0]["role"] == "system"
            yield "Hello "
            yield "there"

    monkeypatch.setenv("MAYSON_ROUTER_BASE_URL", "https://router.example/v1")
    monkeypatch.setenv("MAYSON_ROUTER_API_KEY", "test-key")
    monkeypatch.setenv("MAYSON_ROUTER_DEFAULT_MODEL", "general-model")
    monkeypatch.delenv("MAYSON_ROUTER_FAST_MODEL", raising=False)
    monkeypatch.delenv("MAYSON_ROUTER_REASONING_MODEL", raising=False)
    monkeypatch.setattr(main_module, "MaysonRouterClient", FakeClient)

    with TestClient(app) as client:
        response = client.post(
            "/api/v1/assistant/respond",
            json={"messages": [{"role": "user", "content": "Hello there"}]},
        )

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert '"type": "meta"' in response.text
    assert '"type": "delta", "text": "Hello "' in response.text
    assert '"type": "done"' in response.text

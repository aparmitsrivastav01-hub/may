from __future__ import annotations

import asyncio
import json
import logging
import os
from contextlib import suppress
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse

from app.llm.router import (
    MaysonRouterClient,
    RouterConfig,
    MaysonRouterError,
    build_messages,
    select_model_route,
)
from app.llm.schemas import AssistantRequest
from fastapi.middleware.cors import CORSMiddleware

BACKEND_DIR = Path(__file__).resolve().parents[1]
load_dotenv(BACKEND_DIR / ".env")

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("jarvis.voice")

APP_NAME = "JARVIS API"
SAMPLE_RATE = 16000
FRAME_BYTES = 1024  # 512 mono samples × signed PCM16
# Give Prisma enough time to return the final utterance after the browser sends
# its silence tail. This is bounded so an empty recording cannot hang forever.
FINAL_TRANSCRIPT_TIMEOUT_SECONDS = 4.0
FIRST_PROVIDER_EVENT_TIMEOUT_SECONDS = 1.5


def cors_origins() -> list[str]:
    value = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,tauri://localhost",
    )
    return [origin.strip() for origin in value.split(",") if origin.strip()]


app = FastAPI(title=APP_NAME, version="0.3.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": APP_NAME,
        "provider": "gnani-prisma-v3",
        "configured": bool(os.getenv("GNANI_API_KEY", "").strip()),
        "llm_provider": "mayson-router",
        "llm_configured": RouterConfig.from_env().is_configured,
    }


@app.post("/api/v1/assistant/respond")
async def assistant_respond(request: AssistantRequest) -> StreamingResponse:
    """Stream a JARVIS response from Mayson Router using SSE.

    This milestone only supports text generation. Tool calling and persistent
    memory are deliberately not connected yet.
    """
    config = RouterConfig.from_env()
    if not config.is_configured:
        missing = []
        if not config.base_url:
            missing.append("MAYSON_ROUTER_BASE_URL")
        if not config.api_key:
            missing.append("MAYSON_ROUTER_API_KEY")
        if not config.default_model:
            missing.append("MAYSON_ROUTER_DEFAULT_MODEL")
        raise HTTPException(
            status_code=503,
            detail="Mayson Router is not configured. Set: " + ", ".join(missing),
        )

    history = [message.model_dump() for message in request.messages]
    route = select_model_route(history[-1]["content"], config)
    client = MaysonRouterClient(config)

    async def event_stream():
        meta = {
            "type": "meta",
            "provider": "Mayson Router",
            "model": route.model,
            "route": route.name,
            "route_reason": route.reason,
        }
        yield "data: " + json.dumps(meta, ensure_ascii=False) + "\n\n"
        try:
            async for delta in client.stream_text(
                model=route.model,
                messages=build_messages(history),
            ):
                yield "data: " + json.dumps(
                    {"type": "delta", "text": delta}, ensure_ascii=False
                ) + "\n\n"
            yield "data: {\"type\": \"done\"}\n\n"
        except MaysonRouterError as exc:
            logger.warning("Mayson Router request failed: %s", exc)
            yield "data: " + json.dumps(
                {"type": "error", "message": str(exc)}, ensure_ascii=False
            ) + "\n\n"
        except Exception:
            logger.exception("Unexpected Mayson Router error")
            yield "data: " + json.dumps(
                {
                    "type": "error",
                    "message": "JARVIS could not get a response from Mayson Router. Check backend logs and Router configuration.",
                },
                ensure_ascii=False,
            ) + "\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


async def send_event(websocket: WebSocket, event_type: str, **payload: Any) -> None:
    await websocket.send_json({"type": event_type, **payload})


async def drain_final_transcript(
    *,
    provider_changed: asyncio.Event,
    counters: dict[str, int],
) -> None:
    """Wait briefly for Prisma's VAD/ASR result after the browser stops audio.

    A processing event is emitted when VAD closes an utterance. We wait for its
    corresponding transcript, but also allow a transcript to arrive directly.
    The timeout is deliberately bounded for silence-only sessions.
    """
    initial_processing = counters["processing"]
    initial_transcripts = counters["transcripts"]

    async def wait_for_transcript(timeout_seconds: float) -> bool:
        deadline = asyncio.get_running_loop().time() + timeout_seconds
        while counters["transcripts"] == initial_transcripts:
            remaining = deadline - asyncio.get_running_loop().time()
            if remaining <= 0:
                return False
            provider_changed.clear()
            # Re-check after clearing to avoid losing an event in the small
            # interval between the condition check and Event.clear().
            if counters["transcripts"] > initial_transcripts:
                return True
            try:
                await asyncio.wait_for(provider_changed.wait(), timeout=remaining)
            except asyncio.TimeoutError:
                return False
        return True

    # A VAD processing event may have arrived just before the local stop frame.
    # In that case a transcript is already in flight and deserves the longer
    # timeout immediately.
    if counters["processing"] > counters["transcripts"]:
        if not await wait_for_transcript(FINAL_TRANSCRIPT_TIMEOUT_SECONDS):
            logger.warning("Timed out waiting for final Gnani transcript")
        return

    # Otherwise wait briefly for VAD to close the final utterance. If it emits
    # processing, wait for the matching transcript; if it emits a transcript
    # directly, we are already done.
    deadline = asyncio.get_running_loop().time() + FIRST_PROVIDER_EVENT_TIMEOUT_SECONDS
    while (
        counters["processing"] == initial_processing
        and counters["transcripts"] == initial_transcripts
    ):
        remaining = deadline - asyncio.get_running_loop().time()
        if remaining <= 0:
            return
        provider_changed.clear()
        if (
            counters["processing"] != initial_processing
            or counters["transcripts"] != initial_transcripts
        ):
            break
        try:
            await asyncio.wait_for(provider_changed.wait(), timeout=remaining)
        except asyncio.TimeoutError:
            return

    if counters["transcripts"] > initial_transcripts:
        return
    if counters["processing"] > initial_processing:
        if not await wait_for_transcript(FINAL_TRANSCRIPT_TIMEOUT_SECONDS):
            logger.warning("Timed out waiting for final Gnani transcript")


@app.websocket("/api/v1/voice/stream")
async def voice_stream(websocket: WebSocket) -> None:
    """Relay browser PCM frames to Gnani Prisma v3.0 and return transcript events."""
    origin = websocket.headers.get("origin")
    if origin and origin not in cors_origins():
        await websocket.close(code=1008)
        return

    await websocket.accept()
    send_lock = asyncio.Lock()

    async def emit(event_type: str, **payload: Any) -> None:
        async with send_lock:
            await send_event(websocket, event_type, **payload)

    api_key = os.getenv("GNANI_API_KEY", "").strip()
    if not api_key:
        await emit(
            "error",
            code="GNANI_NOT_CONFIGURED",
            message="Add GNANI_API_KEY to backend/.env, then restart the backend.",
        )
        await websocket.close(code=1011)
        return

    try:
        from gnani.stt import (
            GnaniSTTStreamClient,
            StreamErrorEvent,
            StreamProcessingEvent,
            StreamTranscriptEvent,
        )
    except ImportError:
        logger.exception("Gnani SDK is not installed")
        await emit(
            "error",
            code="GNANI_SDK_MISSING",
            message="Gnani SDK is missing. Install backend/requirements.txt.",
        )
        await websocket.close(code=1011)
        return

    model = os.getenv("GNANI_MODEL", "prisma-v3.0").strip()
    language_code = os.getenv("GNANI_LANGUAGE_CODE", "indic-auto").strip()
    output_format = os.getenv("GNANI_FORMAT", "transcribe").strip()

    try:
        client = GnaniSTTStreamClient(
            api_key=api_key,
            model=model,
            language_code=language_code,
            format=output_format,
            sample_rate=SAMPLE_RATE,
        )

        async with client as gnani_stream:
            config = getattr(gnani_stream, "connected_config", None)
            await emit(
                "ready",
                provider="Gnani Prisma v3.0",
                sample_rate=getattr(config, "sample_rate", SAMPLE_RATE),
                format=output_format,
                language=language_code,
            )

            provider_changed = asyncio.Event()
            counters = {"processing": 0, "transcripts": 0}

            async def forward_provider_events() -> None:
                async for event in gnani_stream:
                    if isinstance(event, StreamTranscriptEvent):
                        # Count the event only after the browser-facing send has
                        # completed. Otherwise the stop/drain coroutine can see
                        # the counter update, cancel this task, and drop the
                        # transcript while it is still waiting on send_json().
                        await emit(
                            "transcript",
                            text=event.text,
                            segment_index=getattr(event, "segment_index", None),
                            detected_language=getattr(
                                event, "detected_language_code", None
                            ),
                            latency_ms=getattr(event, "latency", None),
                            is_final=True,
                        )
                        counters["transcripts"] += 1
                        provider_changed.set()
                    elif isinstance(event, StreamProcessingEvent):
                        await emit("processing")
                        counters["processing"] += 1
                        provider_changed.set()
                    elif isinstance(event, StreamErrorEvent):
                        provider_changed.set()
                        await emit(
                            "error",
                            code="GNANI_STREAM_ERROR",
                            message=getattr(event, "message", "Gnani stream error."),
                        )

            reader_task = asyncio.create_task(forward_provider_events())
            should_drain = False
            try:
                while True:
                    message = await websocket.receive()

                    if message.get("type") == "websocket.disconnect":
                        break

                    audio = message.get("bytes")
                    if audio is not None:
                        if len(audio) != FRAME_BYTES:
                            await emit(
                                "error",
                                code="INVALID_AUDIO_FRAME",
                                message=(
                                    f"Expected {FRAME_BYTES} bytes per PCM frame; "
                                    f"received {len(audio)}."
                                ),
                            )
                            continue
                        await gnani_stream.send_audio(audio)
                        continue

                    text_data = message.get("text")
                    if not text_data:
                        continue

                    try:
                        control = json.loads(text_data)
                    except json.JSONDecodeError:
                        await emit(
                            "error",
                            code="INVALID_CONTROL_MESSAGE",
                            message="Control messages must be valid JSON.",
                        )
                        continue

                    if control.get("type") == "stop":
                        should_drain = True
                        break

            except WebSocketDisconnect:
                pass
            finally:
                if should_drain and not reader_task.done():
                    await drain_final_transcript(
                        provider_changed=provider_changed,
                        counters=counters,
                    )
                reader_task.cancel()
                with suppress(asyncio.CancelledError, Exception):
                    await reader_task

        with suppress(Exception):
            await emit("stopped")
        with suppress(Exception):
            await websocket.close(code=1000)

    except Exception:
        logger.exception("Gnani voice session failed")
        with suppress(Exception):
            await emit(
                "error",
                code="VOICE_SESSION_FAILED",
                message=(
                    "The voice session failed. Check the backend logs, Gnani API key "
                    "and Prisma access."
                ),
            )
        with suppress(Exception):
            await websocket.close(code=1011)

# JARVIS FastAPI backend

FastAPI gateway for Gnani Prisma v3.0 streaming speech-to-text and Mayson Router streaming LLM responses.

## Requirements

- Python 3.10+
- Gnani API key with Prisma STT access
- Mayson Router API key and an available model ID
- A Mayson Router OpenAI-compatible Chat Completions base URL (copy it from the account's current docs/console)

## Setup (Windows PowerShell)

```powershell
cd backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Add credentials and model configuration to `.env`:

```env
GNANI_API_KEY=your_gnani_key
MAYSON_ROUTER_BASE_URL=https://your-router-host/v1
MAYSON_ROUTER_API_KEY=your_router_key
MAYSON_ROUTER_DEFAULT_MODEL=your_available_model_id
```

Optional model tiers:

```env
MAYSON_ROUTER_FAST_MODEL=your_fast_model_id
MAYSON_ROUTER_REASONING_MODEL=your_reasoning_model_id
```

Start the server:

```powershell
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Health check: `http://127.0.0.1:8000/health`

## Gnani streaming voice input

WebSocket: `ws://127.0.0.1:8000/api/v1/voice/stream`

The browser captures mono PCM16 audio, resamples it to 16 kHz in an AudioWorklet, and sends exact 1,024-byte frames. The backend forwards frames through the official `gnani-vachana` SDK. Completed transcript segments are emitted as JSON WebSocket events. The Gnani API key remains server-side.

Default Prisma settings:

- Model: `prisma-v3.0`
- Language: `indic-auto`
- Streaming format: `transcribe`
- Sample rate: 16,000 Hz

## Mayson Router LLM

HTTP endpoint: `POST /api/v1/assistant/respond`

Request body:

```json
{
  "messages": [
    {"role": "user", "content": "Hello JARVIS"}
  ]
}
```

The response is Server-Sent Events (`text/event-stream`) with these event payload types:

- `meta`: selected provider, model and route
- `delta`: streamed response text
- `done`: successful completion
- `error`: provider or upstream error

The endpoint adds a JARVIS system instruction and accepts up to 16 user/assistant messages, with each message limited to 8,000 characters. Conversation history is currently kept in frontend memory only; it is not persisted between reloads.

The integration expects an OpenAI-compatible Chat Completions API. `MAYSON_ROUTER_BASE_URL` must include the Router's API prefix (commonly `/v1`); the backend appends `/chat/completions`. The exact Mayson Router host, model IDs, and compatibility must be checked against your own Router console/docs before entering values. This repository deliberately does not invent those values.

### Automatic model selection

JARVIS selects from configured model IDs using a transparent local heuristic:

- Fast model: short, simple or conversational requests.
- Reasoning model: longer or analysis, code, architecture, planning and debugging requests.
- Default model: fallback for all other requests and whenever an optional tier is not configured.

Set `MAYSON_ROUTER_FAST_MODEL` and `MAYSON_ROUTER_REASONING_MODEL` to enable those tiers. `MAYSON_ROUTER_DEFAULT_MODEL` is required. If your Router account provides a documented automatic-routing model ID, you may use that as the default model ID.

### Security and limitations

- Router and Gnani API keys are read only from `backend/.env`.
- No tool calling or external actions are implemented in this phase.
- The model is instructed not to claim actions that have not been performed.
- Conversation history is client-side and ephemeral; no database or long-term memory is connected.
- Live requests require valid credentials and confirmed Router endpoint/model compatibility.

## Frontend configuration

At the repository root, create `.env.local`:

```env
NEXT_PUBLIC_JARVIS_WS_URL=ws://127.0.0.1:8000/api/v1/voice/stream
NEXT_PUBLIC_JARVIS_API_URL=http://127.0.0.1:8000
```

Never put Gnani or Mayson Router API keys in the frontend environment.

# JARVIS

A personal assistant prototype. The current working slice connects Gnani Prisma v3.0 streaming speech recognition to Mayson Router text generation. The Next.js assistant page captures microphone audio, streams PCM to FastAPI, displays the completed transcript, submits it to the LLM and renders the streamed response.

## Run locally

Use two terminals from the repository root.

### 1. Start the FastAPI backend

```powershell
cd backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Add your Gnani key and Mayson Router connection settings to `backend/.env`:

```env
GNANI_API_KEY=your_gnani_key
MAYSON_ROUTER_BASE_URL=https://your-router-host/v1
MAYSON_ROUTER_API_KEY=your_router_key
MAYSON_ROUTER_DEFAULT_MODEL=your_available_model_id
```

The Router base URL and model IDs must be copied from your Mayson Router account's current documentation or console. The adapter expects an OpenAI-compatible Chat Completions endpoint and appends `/chat/completions` to the configured base URL. Do not guess the host or model ID.

Then run:

```powershell
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Health check: http://127.0.0.1:8000/health

### 2. Start the frontend

In another terminal at the repository root:

```powershell
Copy-Item .env.local.example .env.local
npm install
npm run dev
```

Open http://localhost:3000/assistant and allow microphone access. Press **Start voice input**, speak, then press **Stop listening**. Gnani finalizes the transcript; JARVIS automatically sends it to the FastAPI LLM endpoint and streams the response into the page.

## Current scope

- Implemented: browser microphone capture, AudioWorklet resampling to mono PCM16/16 kHz, local WebSocket gateway, Gnani Prisma v3.0 streaming ASR and transcript display.
- Implemented: server-side Mayson Router adapter for streaming OpenAI-compatible Chat Completions; SSE response endpoint; bounded conversation context held in the frontend session; automatic fast/default/reasoning model selection when the corresponding model IDs are configured.
- Not yet implemented: LangChain tool calling, persistent memory, text-to-speech, desktop automation, authentication and conversation persistence.

## LLM routing configuration

Optional model tiers can be configured in `backend/.env`:

```env
MAYSON_ROUTER_FAST_MODEL=your_fast_model_id
MAYSON_ROUTER_REASONING_MODEL=your_reasoning_model_id
```

JARVIS uses a small, transparent request-complexity heuristic: brief conversational prompts can use the fast model; longer or analysis/code-oriented prompts can use the reasoning model; all other requests use the default model. Missing tier models fall back to the default. If Mayson Router exposes a documented automatic-routing model ID for your account, it can be configured as `MAYSON_ROUTER_DEFAULT_MODEL`.

The exact Mayson Router hostname, model IDs, and feature compatibility still require verification against your account documentation. The adapter does not hard-code a guessed endpoint. This phase uses text generation only; tool calling is deliberately not sent to the model yet.

See [`backend/README.md`](backend/README.md) for API details and [`AGENTS.md`](AGENTS.md) for repository notes.

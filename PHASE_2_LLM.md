# JARVIS Phase 2 — Mayson Router LLM

## What changed

- Added `backend/app/llm/router.py`, a server-side streaming adapter for an OpenAI Chat Completions-compatible endpoint.
- Added request validation in `backend/app/llm/schemas.py`.
- Added `POST /api/v1/assistant/respond`, which streams SSE events (`meta`, `delta`, `done`, `error`).
- Added automatic model-tier selection using optional fast, default and reasoning model IDs configured in the backend environment.
- Updated the assistant UI so that after Gnani finalizes a voice transcript, the frontend submits it to FastAPI and renders the streamed JARVIS reply.
- Conversation context is held in frontend memory for the active page session. It is not persisted.
- Added LLM configuration and run instructions to `.env.example` and the READMEs.

## Configuration required

Set these values in `backend/.env` using values copied from the user's Mayson Router console/docs:

```env
MAYSON_ROUTER_BASE_URL=
MAYSON_ROUTER_API_KEY=
MAYSON_ROUTER_DEFAULT_MODEL=
MAYSON_ROUTER_FAST_MODEL=
MAYSON_ROUTER_REASONING_MODEL=
```

The adapter expects an OpenAI-compatible Chat Completions endpoint and appends `/chat/completions` to `MAYSON_ROUTER_BASE_URL`. The base URL normally includes the API prefix, commonly `/v1`.

**Important:** The exact Mayson Router hostname, model IDs, and compatibility were not independently verifiable from publicly accessible Mayson Router documentation during this implementation. Do not treat a guessed URL or model ID as official. Confirm them from the account's own console/docs before the live smoke test.

## Automatic routing behavior

- Short/simple conversational input uses `MAYSON_ROUTER_FAST_MODEL` when configured.
- Long or analysis/code/architecture/planning/debugging requests use `MAYSON_ROUTER_REASONING_MODEL` when configured.
- Other requests use `MAYSON_ROUTER_DEFAULT_MODEL`.
- If a tier model is not configured, JARVIS falls back to the default model.

This is a transparent local heuristic, not a separate classifier model. A documented Router-side auto model alias can be configured as the default model ID if the account provides one.

## Not included in Phase 2

- LangChain or function/tool calling
- Persistent memory or database-backed conversations
- Text-to-speech
- Desktop automation
- Authentication, rate limiting or multi-user isolation

The backend should remain bound to `127.0.0.1` for local development until authentication and rate limiting are added before any public deployment.

## Verification

- Backend tests: 8 passed.
- Python compilation: passed.
- Changed TypeScript/TSX syntax transpilation: passed.
- Full Next.js dependency install/build: not verified; `npm ci` timed out in this environment.
- Live Gnani and Mayson Router requests: not verified; real API credentials and the confirmed Router endpoint/model IDs are not available in this workspace.

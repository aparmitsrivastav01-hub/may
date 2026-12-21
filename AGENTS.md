# AGENTS.md

## Workspace
- This is the JARVIS Next.js 16 App Router project. Work at repository root; do not create a nested project/collection folder.
- Follow `MAYSON.md` for Next.js 16 and Tailwind v4 conventions.
- Frontend: `app/`, `components/`, `lib/`, `public/`.
- Backend: `backend/app/main.py` (FastAPI gateway), `backend/app/llm/` (Mayson Router adapter), and `backend/requirements.txt`.

## Architecture
- `/assistant` renders `components/assistant/AssistantExperience.tsx` and the existing Three.js assistant core.
- `useSpeechInput.ts` captures microphone audio with AudioWorklet, resamples it to mono PCM16/16 kHz, and streams 1,024-byte frames to the FastAPI WebSocket.
- FastAPI forwards audio to the official `gnani-vachana` SDK (`GnaniSTTStreamClient`) using Prisma v3.0 and `indic-auto`.
- After the user stops recording and Gnani finalizes the transcript, the frontend submits the utterance to `POST /api/v1/assistant/respond` and renders streamed SSE deltas.
- `backend/app/llm/router.py` adapts Mayson Router's configured OpenAI-compatible Chat Completions endpoint. The exact host/model IDs must come from the user's current Mayson Router console/docs; do not invent them.
- Automatic routing is a transparent local heuristic across optional fast/reasoning model IDs, with the configured default model as fallback.
- Gnani and Mayson Router API keys are backend-only (`backend/.env`); never expose them to Next.js client code.
- No LangChain tools, persistent memory, TTS, authentication or desktop automation are connected in this phase.

## Current Work
- Voice milestone: implemented locally; live ASR verification requires the user's Gnani key.
- LLM milestone: API adapter, FastAPI SSE endpoint and frontend transcript-to-response flow implemented locally; live verification requires the actual Mayson Router base URL, API key and model IDs.
- Keep responses honest: never claim the model opened apps, sent messages, changed files or executed external actions.

## Verification
- Run backend tests with `cd backend` then `pytest -q`.
- Run frontend checks with `npm run lint` and `npm run build` from the repository root.
- Live provider smoke tests require user credentials and must be reported separately from mock tests.

## Notes
- Prisma streaming expects raw mono signed PCM16 frames of 1,024 bytes, sent at roughly 32 ms cadence for 16 kHz audio.
- Keep browser origins restricted with `CORS_ORIGINS`; if the Tauri origin changes, add its exact origin to `backend/.env`.

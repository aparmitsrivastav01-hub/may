# AGENTS.md

## Workspace
- This is the JARVIS Next.js 16 App Router project. Work at repository root; do not create a nested project/collection folder.
- Follow `MAYSON.md` for Next.js 16 and Tailwind v4 conventions.
- Frontend: `app/`, `components/`, `lib/`, `public/`.
- Voice backend: `backend/app/main.py` (FastAPI WebSocket gateway) and `backend/requirements.txt`.

## Architecture
- `/assistant` renders `components/assistant/AssistantExperience.tsx` and the existing Three.js assistant core.
- `useSpeechInput.ts` captures microphone audio with AudioWorklet, resamples it to mono PCM16/16 kHz, and streams 1,024-byte frames to the FastAPI WebSocket.
- `public/pcm-capture.worklet.js` is the browser audio resampler/PCM frame producer.
- FastAPI forwards audio to the official `gnani-vachana` SDK (`GnaniSTTStreamClient`) using Prisma v3.0, `indic-auto` and `transliterate` output by default.
- The Gnani API key is read only by the backend from `backend/.env`; never expose it to Next.js client code.
- This milestone stops at speech-to-text. LLM routing, LangChain tools, memory and TTS are not connected.

## Current Work
- Status: implemented locally; live provider verification requires the user's Gnani API key.
- Changed paths: assistant UI/hook, AudioWorklet, FastAPI backend, backend docs/tests, root README and environment examples.
- Next: user adds `GNANI_API_KEY`, runs both servers, and tests a real microphone session.

## Verification
- Python `compileall`: passed.
- Backend pytest: 2 passed (health endpoint and missing-key WebSocket path).
- Live Gnani connection and full Next.js build: not run in this environment (no Gnani key and frontend dependencies are not installed).

## Notes
- Prisma streaming expects raw mono signed PCM16 frames of 1,024 bytes, sent at roughly 32 ms cadence for 16 kHz audio.
- Keep browser origins restricted with `CORS_ORIGINS`; if the Tauri origin changes, add its exact origin to `backend/.env`.

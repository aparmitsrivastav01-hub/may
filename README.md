# JARVIS

A personal assistant prototype. The current working slice is real-time voice input: the Next.js assistant page captures microphone audio, streams PCM to a local FastAPI gateway, and displays completed speech segments transcribed by Gnani Prisma v3.0.

## Run locally

Use two terminals from the repository root.

### 1. Start the voice backend

```powershell
cd backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Add `GNANI_API_KEY` to `backend/.env`, then run:

```powershell
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 2. Start the frontend

In another terminal at the repository root:

```powershell
Copy-Item .env.local.example .env.local
npm install
npm run dev
```

Open http://localhost:3000/assistant. Allow microphone access and press **Start speaking**. Completed transcript segments appear in the transcript panel.

## Current scope

- Implemented: browser microphone capture, AudioWorklet resampling to mono PCM16/16 kHz, local WebSocket gateway, Gnani Prisma v3.0 streaming ASR and transcript display.
- Not yet implemented: LLM inference, model routing, LangChain tools, memory, TTS, desktop automation.

See [`backend/README.md`](backend/README.md) for backend configuration and [`AGENTS.md`](AGENTS.md) for repository notes.

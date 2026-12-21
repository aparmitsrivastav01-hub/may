"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceConnectionStatus =
  | "idle"
  | "connecting"
  | "listening"
  | "processing"
  | "finalizing";

interface VoiceServerEvent {
  type?: string;
  text?: string;
  message?: string;
  code?: string;
  [key: string]: unknown;
}

interface AudioResources {
  stream: MediaStream | null;
  context: AudioContext | null;
  source: MediaStreamAudioSourceNode | null;
  processor: AudioWorkletNode | null;
  mute: GainNode | null;
}

const DEFAULT_SOCKET_URL = "ws://127.0.0.1:8000/api/v1/voice/stream";
const SOCKET_URL = process.env.NEXT_PUBLIC_JARVIS_WS_URL || DEFAULT_SOCKET_URL;
const PCM_FRAME_BYTES = 1024;
const PCM_FRAME_INTERVAL_MS = 32;
const FINAL_SILENCE_FRAMES = 16;

function wait(milliseconds: number) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function createEmptyAudioResources(): AudioResources {
  return {
    stream: null,
    context: null,
    source: null,
    processor: null,
    mute: null,
  };
}

/**
 * Streams browser microphone PCM to the local FastAPI gateway. The API key
 * stays on the server; this hook only knows the backend WebSocket URL.
 */
export function useSpeechInput({
  onTranscript,
  onError,
  onStatus,
  onStopped,
}: {
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
  onStatus?: (status: VoiceConnectionStatus) => void;
  onStopped?: () => void;
}) {
  const [supported, setSupported] = useState(false);
  const [status, setStatus] = useState<VoiceConnectionStatus>("idle");
  const socketRef = useRef<WebSocket | null>(null);
  const resourcesRef = useRef<AudioResources>(createEmptyAudioResources());
  const activeRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const handlersRef = useRef({ onTranscript, onError, onStatus, onStopped });

  useEffect(() => {
    handlersRef.current = { onTranscript, onError, onStatus, onStopped };
  }, [onTranscript, onError, onStatus, onStopped]);

  const updateStatus = useCallback((next: VoiceConnectionStatus) => {
    setStatus(next);
    handlersRef.current.onStatus?.(next);
  }, []);

  const releaseAudio = useCallback(async () => {
    const resources = resourcesRef.current;
    resourcesRef.current = createEmptyAudioResources();

    resources.processor?.port.close();
    resources.source?.disconnect();
    resources.processor?.disconnect();
    resources.mute?.disconnect();
    resources.stream?.getTracks().forEach((track) => track.stop());

    if (resources.context && resources.context.state !== "closed") {
      await resources.context.close().catch(() => undefined);
    }
  }, []);

  const finishSession = useCallback(async (closeSocket: boolean) => {
    activeRef.current = false;
    stopRequestedRef.current = false;
    await releaseAudio();

    const socket = socketRef.current;
    socketRef.current = null;
    if (closeSocket && socket && socket.readyState < WebSocket.CLOSING) {
      socket.close();
    }
    updateStatus("idle");
  }, [releaseAudio, updateStatus]);

  useEffect(() => {
    setSupported(
      typeof window !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      "AudioWorkletNode" in window,
    );

    return () => {
      activeRef.current = false;
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
      void releaseAudio();
    };
  }, [releaseAudio]);

  const start = useCallback(async () => {
    if (activeRef.current) return;
    activeRef.current = true;
    stopRequestedRef.current = false;
    updateStatus("connecting");

    try {
      const socket = new WebSocket(SOCKET_URL);
      socket.binaryType = "arraybuffer";
      socketRef.current = socket;

      let resolveReady!: () => void;
      let rejectReady!: (error: Error) => void;
      const ready = new Promise<void>((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
      });

      socket.onmessage = (message: MessageEvent<string>) => {
        let event: VoiceServerEvent;
        try {
          event = JSON.parse(message.data) as VoiceServerEvent;
        } catch {
          return;
        }

        if (event.type === "ready") {
          resolveReady();
          updateStatus("listening");
        } else if (event.type === "processing") {
          updateStatus("processing");
        } else if (event.type === "transcript") {
          const text = typeof event.text === "string" ? event.text.trim() : "";
          if (text) handlersRef.current.onTranscript(text);
          if (!stopRequestedRef.current) updateStatus("listening");
        } else if (event.type === "error") {
          const messageText = typeof event.message === "string"
            ? event.message
            : "Gnani voice input failed.";
          handlersRef.current.onError(messageText);
          rejectReady(new Error(messageText));
          void finishSession(true);
        } else if (event.type === "stopped") {
          // Let the hook publish idle first; the parent can then switch the core
          // to thinking while the transcript is sent to the LLM.
          void finishSession(false).then(() => handlersRef.current.onStopped?.());
          if (socket.readyState < WebSocket.CLOSING) socket.close();
        }
      };

      socket.onerror = () => {
        rejectReady(new Error("Could not connect to the JARVIS voice backend."));
      };
      socket.onclose = (event) => {
        if (activeRef.current && !stopRequestedRef.current && event.code !== 1000) {
          handlersRef.current.onError(
            "The voice connection closed unexpectedly. Check that the backend is running.",
          );
        }
        // The normal `stopped` event already started cleanup. Avoid a second
        // idle transition after onStopped has switched the assistant to thinking.
        if (activeRef.current) void finishSession(false);
      };

      await new Promise<void>((resolve, reject) => {
        if (socket.readyState === WebSocket.OPEN) {
          resolve();
          return;
        }
        socket.addEventListener("open", () => resolve(), { once: true });
        socket.addEventListener(
          "error",
          () => reject(new Error("Could not reach the JARVIS backend at " + SOCKET_URL)),
          { once: true },
        );
      });

      const readyTimeout = window.setTimeout(
        () => rejectReady(new Error("Gnani did not become ready. Check the backend and API key.")),
        15000,
      );
      try {
        await ready;
      } finally {
        window.clearTimeout(readyTimeout);
      }

      if (!activeRef.current || socket.readyState !== WebSocket.OPEN) return;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const context = new AudioContext({ latencyHint: "interactive" });
      await context.audioWorklet.addModule("/pcm-capture.worklet.js");
      await context.resume();

      const source = context.createMediaStreamSource(stream);
      const processor = new AudioWorkletNode(context, "jarvis-pcm-capture", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { targetSampleRate: 16000 },
      });
      const mute = context.createGain();
      mute.gain.value = 0;

      processor.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        if (socket.readyState === WebSocket.OPEN && !stopRequestedRef.current) {
          socket.send(event.data);
        }
      };

      source.connect(processor);
      processor.connect(mute);
      mute.connect(context.destination);
      resourcesRef.current = { stream, context, source, processor, mute };
      updateStatus("listening");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Voice input could not start.";
      if (activeRef.current) handlersRef.current.onError(message);
      await finishSession(true);
    }
  }, [finishSession, updateStatus]);

  const stop = useCallback(async () => {
    const socket = socketRef.current;
    if (!activeRef.current || !socket || socket.readyState !== WebSocket.OPEN) return;

    stopRequestedRef.current = true;
    updateStatus("finalizing");
    await releaseAudio();

    // Feed a short, real-time silence tail so Prisma's VAD can close the last
    // spoken segment before the provider socket is closed.
    const silence = new ArrayBuffer(PCM_FRAME_BYTES);
    for (let index = 0; index < FINAL_SILENCE_FRAMES; index += 1) {
      if (socket.readyState !== WebSocket.OPEN) break;
      socket.send(silence.slice(0));
      await wait(PCM_FRAME_INTERVAL_MS);
    }

    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: "stop" }));
    }
  }, [releaseAudio, updateStatus]);

  return {
    supported,
    listening: status === "listening" || status === "processing",
    connecting: status === "connecting",
    finalizing: status === "finalizing",
    status,
    start,
    stop,
  };
}

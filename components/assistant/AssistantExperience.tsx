"use client";

import { useCallback, useEffect, useState } from "react";
import type { AssistantState, NoticeItem } from "@/lib/assistant/types";

import AssistantHeader from "./AssistantHeader";
import CoreStage from "./CoreStage";
import VoiceInputPanel from "./VoiceInputPanel";
import { useSpeechInput, type VoiceConnectionStatus } from "./useSpeechInput";

let noticeSequence = 0;

function makeNotice(text: string): NoticeItem {
  noticeSequence += 1;
  return { id: `notice-${Date.now()}-${noticeSequence}`, text, tone: "warn", at: Date.now() };
}

function toAssistantState(status: VoiceConnectionStatus): AssistantState {
  if (status === "listening") return "listening";
  if (status === "processing" || status === "finalizing" || status === "connecting") {
    return "thinking";
  }
  return "idle";
}

export default function AssistantExperience() {
  const [assistantState, setAssistantState] = useState<AssistantState>("idle");
  const [transcript, setTranscript] = useState("");
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [reducedMotion, setReducedMotion] = useState(false);

  const handleTranscript = useCallback((text: string) => {
    setTranscript((previous) => [previous.trim(), text.trim()].filter(Boolean).join(" "));
  }, []);

  const handleVoiceStatus = useCallback((status: VoiceConnectionStatus) => {
    setAssistantState(toAssistantState(status));
  }, []);

  const handleVoiceError = useCallback((message: string) => {
    setNotices((previous) => [...previous, makeNotice(message)].slice(-2));
    setAssistantState("idle");
  }, []);

  const {
    supported,
    listening,
    connecting,
    finalizing,
    start,
    stop,
  } = useSpeechInput({
    onTranscript: handleTranscript,
    onError: handleVoiceError,
    onStatus: handleVoiceStatus,
  });

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const clearTranscript = useCallback(() => {
    setTranscript("");
    setNotices([]);
  }, []);

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <AssistantHeader />

      <main className="shell flex min-h-[calc(100dvh-4rem)] flex-col items-center pb-8 pt-7 sm:pb-12 sm:pt-9">
        <div className="w-full max-w-4xl">
          <div className="text-center">
            <p className="text-[0.65rem] font-medium uppercase tracking-[0.32em] text-graphite">
              JARVIS · Voice interface
            </p>
            <h1 className="mt-3 text-[clamp(1.85rem,4vw,2.7rem)] font-medium leading-[1.04] tracking-[-0.045em] text-ink">
              {assistantState === "listening"
                ? "I'm listening."
                : assistantState === "thinking"
                  ? "Got it. One moment."
                  : "How can I help?"}
            </h1>
            <p className="mx-auto mt-3 max-w-lg text-[0.88rem] leading-relaxed text-graphite">
              Speak naturally in English, Hindi or Hinglish. Your recognized words will appear below.
            </p>
          </div>

          <div className="mt-1 flex flex-col items-center sm:mt-3">
            <CoreStage state={assistantState} reducedMotion={reducedMotion} />

            <div
              role="status"
              aria-live="polite"
              className="-mt-2 inline-flex items-center gap-2 rounded-full border border-hair bg-white/90 px-3.5 py-1.5 text-[0.7rem] font-medium text-charcoal shadow-sm"
            >
              <span
                aria-hidden="true"
                className={[
                  "h-1.5 w-1.5 rounded-full",
                  assistantState === "idle" ? "bg-graphite/50" : "animate-pulse bg-ink",
                ].join(" ")}
              />
              {connecting
                ? "Connecting to Gnani"
                : finalizing
                  ? "Finalizing your words"
                  : assistantState === "idle"
                    ? "Standing by"
                    : assistantState === "listening"
                      ? "Listening to you"
                      : "Transcribing audio"}
            </div>
          </div>

          {notices.length > 0 ? (
            <ul className="mx-auto mt-5 w-full max-w-2xl space-y-2" aria-live="polite">
              {notices.map((notice) => (
                <li
                  key={notice.id}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[0.82rem] leading-relaxed text-amber-950"
                >
                  {notice.text}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="mx-auto mt-5 w-full max-w-2xl sm:mt-6">
            <VoiceInputPanel
              supported={supported}
              listening={listening}
              connecting={connecting}
              finalizing={finalizing}
              transcript={transcript}
              onStart={() => {
                setNotices([]);
                void start();
              }}
              onStop={() => void stop()}
              onClear={clearTranscript}
            />
            <p className="mt-3 text-center text-[0.66rem] leading-relaxed text-graphite/75">
              Gnani Prisma v3.0 · Automatic language detection · Your API key stays on the backend
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AssistantState, NoticeItem } from "@/lib/assistant/types";
import { streamAssistantResponse, type ChatMessage, type ChatMeta } from "@/lib/assistant/chat";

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
  const [conversation, setConversation] = useState<ChatMessage[]>([]);
  const [assistantReply, setAssistantReply] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatMeta, setChatMeta] = useState<ChatMeta | null>(null);
  const [chatError, setChatError] = useState("");
  const transcriptTurnRef = useRef("");
  const conversationRef = useRef<ChatMessage[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const handleTranscript = useCallback((text: string) => {
    const normalized = text.trim();
    if (!normalized) return;
    transcriptTurnRef.current = [transcriptTurnRef.current.trim(), normalized]
      .filter(Boolean)
      .join(" ");
    setTranscript((previous) => [previous.trim(), normalized].filter(Boolean).join(" "));
  }, []);

  const sendToJARVIS = useCallback(async (rawText: string) => {
    const text = rawText.trim();
    if (!text) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setChatBusy(true);
    setChatError("");
    setAssistantReply("");
    setChatMeta(null);
    setAssistantState("thinking");

    const nextHistory = [
      ...conversationRef.current,
      { role: "user" as const, content: text },
    ].slice(-16);
    conversationRef.current = nextHistory;
    setConversation(nextHistory);

    let accumulated = "";
    try {
      await streamAssistantResponse(nextHistory, {
        onMeta: (meta) => setChatMeta(meta),
        onDelta: (delta) => {
          accumulated += delta;
          setAssistantReply(accumulated);
        },
      }, controller.signal);

      if (accumulated.trim()) {
        const completedHistory = [
          ...conversationRef.current,
          { role: "assistant" as const, content: accumulated.trim() },
        ].slice(-16);
        conversationRef.current = completedHistory;
        setConversation(completedHistory);
        setAssistantReply("");
      }
      setAssistantState("idle");
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : "JARVIS could not get a response.";
      setChatError(message);
      setNotices((previous) => [...previous, makeNotice(message)].slice(-2));
      setAssistantState("idle");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (!controller.signal.aborted) setChatBusy(false);
    }
  }, []);

  const handleVoiceStatus = useCallback((status: VoiceConnectionStatus) => {
    setAssistantState(toAssistantState(status));
  }, []);

  const handleVoiceError = useCallback((message: string) => {
    setNotices((previous) => [...previous, makeNotice(message)].slice(-2));
    setAssistantState("idle");
  }, []);

  const handleVoiceStopped = useCallback(() => {
    const completedTranscript = transcriptTurnRef.current;
    transcriptTurnRef.current = "";
    if (completedTranscript.trim()) void sendToJARVIS(completedTranscript);
  }, [sendToJARVIS]);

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
    onStopped: handleVoiceStopped,
  });

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const clearTranscript = useCallback(() => {
    setTranscript("");
    transcriptTurnRef.current = "";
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
                  ? "Let me think."
                  : assistantState === "executing"
                    ? "Working on it."
                    : "How can I help?"}
            </h1>
            <p className="mx-auto mt-3 max-w-lg text-[0.88rem] leading-relaxed text-graphite">
              Speak naturally in English, Hindi or Hinglish. JARVIS will transcribe your request and respond.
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
                  : chatBusy
                    ? "JARVIS is responding"
                    : assistantState === "idle"
                      ? "Standing by"
                      : assistantState === "listening"
                        ? "Listening to you"
                        : "Processing your request"}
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
                setChatError("");
                transcriptTurnRef.current = "";
                void start();
              }}
              onStop={() => void stop()}
              onClear={clearTranscript}
            />

            {(conversation.length > 0 || assistantReply || chatError) ? (
              <section className="mt-4 overflow-hidden rounded-2xl border border-hair bg-white shadow-[0_16px_55px_rgba(20,20,20,0.035)]">
                <div className="flex items-center justify-between gap-3 border-b border-hair px-4 py-3 sm:px-5">
                  <p className="text-[0.66rem] font-medium uppercase tracking-[0.18em] text-graphite">
                    JARVIS response
                  </p>
                  <span className="text-[0.68rem] text-graphite">
                    {chatBusy ? "Generating" : chatMeta ? `${chatMeta.provider} · ${chatMeta.model}` : "Mayson Router"}
                  </span>
                </div>
                <div className="space-y-4 px-4 py-4 sm:px-5">
                  {conversation.slice(-6).map((message, index) => (
                    <div key={`${message.role}-${index}`} className="space-y-1">
                      <p className="text-[0.62rem] font-medium uppercase tracking-[0.16em] text-graphite">
                        {message.role === "user" ? "You" : "JARVIS"}
                      </p>
                      <p className="whitespace-pre-wrap break-words text-[0.88rem] leading-relaxed text-charcoal">
                        {message.content}
                      </p>
                    </div>
                  ))}
                  {assistantReply ? (
                    <div className="space-y-1">
                      <p className="text-[0.62rem] font-medium uppercase tracking-[0.16em] text-graphite">
                        JARVIS · {chatMeta?.route || "responding"} model
                      </p>
                      <p className="whitespace-pre-wrap break-words text-[0.9rem] leading-relaxed text-ink">
                        {assistantReply}
                        {chatBusy ? <span className="ml-1 inline-block h-4 w-1 animate-pulse bg-ink/60 align-middle" /> : null}
                      </p>
                    </div>
                  ) : chatBusy ? (
                    <p className="text-[0.85rem] text-graphite">Connecting to Mayson Router…</p>
                  ) : null}
                  {chatError ? <p className="text-[0.82rem] text-amber-900">{chatError}</p> : null}
                </div>
              </section>
            ) : null}

            <p className="mt-3 text-center text-[0.66rem] leading-relaxed text-graphite/75">
              Gnani Prisma v3.0 · Mayson Router · Automatic model routing · Tools not connected yet
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

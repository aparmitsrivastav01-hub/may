"use client";

import {
  AudioLines,
  Check,
  LoaderCircle,
  Mic,
  MicOff,
  Radio,
  X,
} from "lucide-react";

interface VoiceInputPanelProps {
  supported: boolean;
  listening: boolean;
  connecting: boolean;
  finalizing: boolean;
  transcript: string;
  onStart: () => void;
  onStop: () => void;
  onClear: () => void;
}

export default function VoiceInputPanel({
  supported,
  listening,
  connecting,
  finalizing,
  transcript,
  onStart,
  onStop,
  onClear,
}: VoiceInputPanelProps) {
  const busy = connecting || finalizing;
  const active = listening;
  const buttonLabel = connecting
    ? "Connecting to Gnani"
    : finalizing
      ? "Finishing transcript"
      : active
        ? "Stop listening"
        : "Start voice input";

  return (
    <section
      aria-label="JARVIS voice input"
      className="w-full overflow-hidden rounded-2xl border border-hair bg-white shadow-[0_16px_55px_rgba(20,20,20,0.045)]"
    >
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={[
              "grid h-11 w-11 shrink-0 place-items-center rounded-full border transition-colors",
              active
                ? "border-ink bg-ink text-white"
                : "border-hair bg-wash text-charcoal",
            ].join(" ")}
          >
            {connecting || finalizing ? (
              <LoaderCircle className="h-[1.1rem] w-[1.1rem] animate-spin" aria-hidden="true" />
            ) : active ? (
              <AudioLines className="h-[1.1rem] w-[1.1rem] animate-pulse" aria-hidden="true" />
            ) : (
              <Mic className="h-[1.1rem] w-[1.1rem]" aria-hidden="true" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-[0.88rem] font-medium text-ink">Voice input</p>
              <span className="inline-flex items-center gap-1.5 text-[0.65rem] uppercase tracking-[0.14em] text-graphite">
                <Radio className={`h-3 w-3 ${active ? "animate-pulse text-ink" : ""}`} />
                {connecting
                  ? "Connecting"
                  : finalizing
                    ? "Finalizing"
                    : active
                      ? "Live"
                      : "Ready"}
              </span>
            </div>
            <p className="mt-1 max-w-[38rem] text-[0.76rem] leading-relaxed text-graphite">
              {connecting
                ? "Opening a secure local connection to the voice service."
                : finalizing
                  ? "Waiting for Gnani to return the last spoken segment."
                  : active
                    ? "Speak naturally in Hindi, English or Hinglish. Select stop when finished."
                    : supported
                      ? "Start speaking and your recognized words will appear below."
                      : "Microphone access and AudioWorklet are required in this browser."}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={active ? onStop : onStart}
          disabled={!supported || busy}
          aria-label={buttonLabel}
          aria-pressed={active}
          className={[
            "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-[0.8rem] font-medium transition-all",
            active
              ? "bg-ink text-white hover:bg-charcoal"
              : "border border-hair bg-wash text-ink hover:border-ink/25 hover:bg-[#efefed]",
            !supported || busy ? "cursor-not-allowed opacity-45" : "",
          ].join(" ")}
        >
          {active ? (
            <MicOff className="h-4 w-4" aria-hidden="true" />
          ) : busy ? (
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Mic className="h-4 w-4" aria-hidden="true" />
          )}
          {buttonLabel}
        </button>
      </div>

      <div className="border-t border-hair bg-wash/55 px-4 py-4 sm:px-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[0.66rem] font-medium uppercase tracking-[0.18em] text-graphite">
            <AudioLines className="h-3.5 w-3.5" aria-hidden="true" />
            Recognized text
          </div>
          {transcript ? (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-1.5 text-[0.72rem] text-graphite transition-colors hover:text-ink"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear
            </button>
          ) : null}
        </div>

        <div
          aria-live="polite"
          aria-atomic="true"
          className="mt-2 min-h-11 whitespace-pre-wrap break-words text-left text-[0.9rem] leading-relaxed text-charcoal"
        >
          {transcript ? (
            <div className="flex items-start gap-2">
              <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-graphite" aria-hidden="true" />
              <span>{transcript}</span>
            </div>
          ) : (
            <span className="text-[0.8rem] text-graphite/75">
              Your transcript will appear here after a speech segment is recognized.
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

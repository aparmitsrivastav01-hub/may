"use client";

import Link from "next/link";
import { ArrowUpRight, AudioLines } from "lucide-react";

/** Minimal masthead for the live assistant workspace. */
export default function AssistantHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-hair/80 bg-paper/88 backdrop-blur-xl">
      <div className="shell flex h-16 items-center justify-between gap-4">
        <Link
          href="/"
          className="text-[0.78rem] font-semibold uppercase tracking-[0.32em] text-ink transition-opacity hover:opacity-60"
        >
          JARVIS
        </Link>

        <div className="flex items-center gap-4">
          <span className="hidden items-center gap-2 rounded-full border border-hair bg-wash/70 px-3 py-1.5 text-[0.65rem] font-medium uppercase tracking-[0.17em] text-graphite sm:inline-flex">
            <AudioLines className="h-3.5 w-3.5" aria-hidden="true" />
            Voice workspace
          </span>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[0.78rem] text-graphite transition-colors hover:text-ink"
          >
            Home
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  );
}

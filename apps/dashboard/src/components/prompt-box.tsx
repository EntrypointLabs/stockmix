"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function PromptBox({ initial = "", autoFocus = false }: { initial?: string; autoFocus?: boolean }) {
  const router = useRouter();
  const [text, setText] = useState(initial);
  const go = (q: string) => q.trim() && router.push(`/create?q=${encodeURIComponent(q.trim())}`);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        go(text);
      }}
      className="flex w-full items-center gap-2 rounded-full border border-line bg-panel py-1.5 pl-5 pr-1.5 focus-within:border-brand"
    >
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden className="shrink-0 text-ink-3">
        <path d="M9 2.5v13M2.5 9h13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <input
        value={text}
        maxLength={1200}
        onChange={(e) => setText(e.target.value)}
        autoFocus={autoFocus}
        aria-label="Describe the index you want"
        placeholder="Describe an index: robotics, no crypto, max 25% each"
        className="h-11 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-ink-3"
      />
      <button
        type="submit"
        disabled={!text.trim()}
        className="h-10 shrink-0 rounded-full bg-brand px-4 text-[13px] font-semibold text-white transition-[transform,background-color] hover:bg-brand-deep active:scale-[0.97] disabled:bg-tray disabled:text-ink-3"
      >
        Build
      </button>
    </form>
  );
}

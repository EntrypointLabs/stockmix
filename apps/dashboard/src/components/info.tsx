"use client";

import { useLayoutEffect, useRef, useState } from "react";

const EDGE = 8;

/** A small ⓘ that shows a short explanation on hover, focus or tap, so labels can stay short (Coinbase-style). */
export function Info({ text, label }: { text: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [shift, setShift] = useState(0);
  const tip = useRef<HTMLSpanElement>(null);

  // Centred on the icon, then nudged back inside the viewport when the icon sits near a screen edge. Measured before paint,
  // so an open tip never pokes past the screen edge for a frame.
  useLayoutEffect(() => {
    if (!open || !tip.current) return;
    const box = tip.current.getBoundingClientRect();
    const left = box.left - shift;
    const over = left + box.width - (document.documentElement.clientWidth - EDGE);
    setShift(left < EDGE ? EDGE - left : over > 0 ? -over : 0);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <span className="relative inline-flex align-middle" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-label={`About ${label}`} aria-expanded={open}
        onClick={() => setOpen(true)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
        className="relative grid h-4 w-4 place-items-center rounded-full text-ink-3 transition-colors before:absolute before:-inset-3.5 hover:text-ink focus-visible:text-ink">
        <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M8 7.2v4M8 4.8v.01" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      </button>
      {/* Closed tips leave the layout entirely: an invisible one near a screen edge still widened the page on iOS Safari. */}
      <span ref={tip} role="tooltip" style={{ transform: `translateX(calc(-50% + ${shift}px))` }}
        className={`pointer-events-none absolute bottom-[calc(100%+6px)] left-1/2 z-30 w-56 max-w-[calc(100vw-16px)] rounded-lg bg-tray px-3 py-2 text-left text-[12px] font-normal leading-snug text-ink shadow-lg ring-1 ring-line ${open ? "block" : "hidden"}`}>
        {text}
      </span>
    </span>
  );
}

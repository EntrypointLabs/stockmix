"use client";

import { useEffect, useState } from "react";
import { LIVE } from "./network";
import snapshot from "./tradable.snapshot.json";

/** Stocks that could be bought and sold on Base when last surveyed. Only used to list likely ones first. */
export const LIKELY = new Set<string>(snapshot);

const BATCH = 12;

/** Whether each stock can be bought on Base now. A symbol is missing until it has been checked, and always on the test network. */
export function useTradable(wanted: string[] | ((known: Record<string, boolean>) => string[])) {
  const [known, setKnown] = useState<Record<string, boolean>>({});
  const symbols = typeof wanted === "function" ? wanted(known) : wanted;
  const missing = LIVE ? [...new Set(symbols)].filter((symbol) => !(symbol in known)).slice(0, BATCH).sort().join(",") : "";
  useEffect(() => {
    if (!missing) return;
    const abort = new AbortController();
    // Typing in the search changes the list on every key, so wait for it to settle.
    const timer = setTimeout(() => {
      fetch(`/api/tradable?symbols=${encodeURIComponent(missing)}`, { signal: abort.signal })
        .then((response) => response.ok ? response.json() : null)
        .then((found: Record<string, boolean> | null) => { if (found) setKnown((current) => ({ ...current, ...found })); }, () => {});
    }, 300);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [missing]);
  return known;
}

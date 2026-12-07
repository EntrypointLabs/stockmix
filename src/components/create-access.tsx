"use client";

import { useStore } from "@/lib/store";

/** Waits for the session to load. Building needs no account; publishing asks for one at the last step. */
export function CreateAccess({ children }: { children: React.ReactNode }) {
  const { ready, error } = useStore();
  if (!ready) return <p role="status" className="text-sm text-ink-2">Loading the builder…</p>;
  if (error) return <p role="alert" className="text-sm text-down">{error}</p>;
  return children;
}

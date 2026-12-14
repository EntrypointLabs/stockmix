"use client";

import Link from "next/link";
import { useState } from "react";
import type { Order } from "@/lib/index-model";
import { NOTE_LENGTH } from "@/lib/social";
import { useStore } from "@/lib/store";
import { BUY_BUTTON, QUIET_BUTTON } from "./ui";

/** Offered on a filled order: post it to the feed with a reason. Nothing is shared unless this is pressed. */
export function ShareTrade({ order, onDone }: { order: Order; onDone: () => void }) {
  const transact = useStore((s) => s.transact);
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "posted">("idle");
  const [error, setError] = useState("");

  async function share() {
    setState("busy"); setError("");
    try {
      await transact({ action: "post", orderId: order.id, note });
      setState("posted");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t post your trade. Try again.");
      setState("idle");
    }
  }

  if (state === "posted") return (
    <div className="mt-4">
      <p role="status" className="text-[14px] font-medium text-up">Posted to the feed.</p>
      <Link href="/feed?tab=all" onClick={onDone} className={`${BUY_BUTTON} mt-3 grid place-items-center`}>See your post</Link>
      <button type="button" onClick={onDone} className={QUIET_BUTTON}>Done</button>
    </div>
  );
  return (
    <div className="mt-4">
      <label className="block">
        <span className="text-[14px] font-semibold">Why did you {order.side}?</span>
        <textarea value={note} maxLength={NOTE_LENGTH} rows={2} onChange={(event) => setNote(event.target.value)}
          placeholder="One line is enough"
          className="mt-2 block w-full resize-none rounded-xl border border-line bg-transparent px-3 py-2.5 text-[16px] leading-snug outline-none focus:border-brand sm:text-[15px]" />
      </label>
      <p className="mt-1.5 text-[13px] text-ink-3">Anyone can see this post. The amount stays private.</p>
      {error && <p role="alert" className="mt-2 text-[13px] text-down">{error}</p>}
      <button type="button" disabled={state === "busy"} onClick={() => void share()} className={`${BUY_BUTTON} mt-3`}>{state === "busy" ? "Posting…" : "Post to feed"}</button>
      <button type="button" disabled={state === "busy"} onClick={onDone} className={QUIET_BUTTON}>Done</button>
    </div>
  );
}

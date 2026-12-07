"use client";

import Link from "next/link";
import { useEffect } from "react";
import { reportError } from "@/lib/report-error";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { reportError(error); }, [error]);
  return (
    <div className="mx-auto max-w-md py-24 text-center">
      <p aria-hidden className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-tray text-xl font-bold text-ink">!</p>
      <h1 className="mt-5 text-[26px] font-semibold tracking-[-0.02em]">This page hit a problem</h1>
      <p className="mt-2 text-ink-2">Your money and orders are safe. Try again, or head back to Markets.</p>
      <div className="mt-7 flex justify-center gap-2">
        <button type="button" onClick={() => retry()} className="rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-deep">Try again</button>
        <Link href="/explore" className="rounded-full bg-tray px-5 py-2.5 text-sm font-semibold hover:bg-tray-hover">Markets</Link>
      </div>
    </div>
  );
}

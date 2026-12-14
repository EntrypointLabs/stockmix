"use client";

import { useEffect } from "react";
import { keptTrades, reportSent } from "@/lib/sent-trades";
import { useStore } from "@/lib/store";

/** Reports trades whose confirmation never reached the server, when the app opens and when the connection returns. */
export function ResendTrades() {
  const account = useStore((s) => s.account?.id);
  useEffect(() => {
    if (!account) return;
    let running = false;
    const resend = async () => {
      if (running) return;
      running = true;
      for (const trade of keptTrades(account)) {
        const sent = await reportSent(trade).catch(() => null);
        if (sent?.desk && useStore.getState().account?.id === account) useStore.getState().apply(sent.desk);
      }
      running = false;
    };
    void resend();
    window.addEventListener("online", resend);
    window.addEventListener("focus", resend);
    return () => { window.removeEventListener("online", resend); window.removeEventListener("focus", resend); };
  }, [account]);
  return null;
}

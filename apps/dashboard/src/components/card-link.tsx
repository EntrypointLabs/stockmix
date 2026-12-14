"use client";

import { toPng } from "html-to-image";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { cardUrl } from "@/lib/card-key";
import type { GiftCardView } from "@/lib/cards";
import { GiftCard } from "./gift-card";

type Linked = Pick<GiftCardView, "code" | "link">;

/** The card's link as a QR code, or empty when this browser can't make the full link. */
export function useCardQr({ code, link }: Linked) {
  const [qr, setQr] = useState("");
  useEffect(() => {
    let live = true;
    const url = cardUrl({ code, link });
    if (!url) return;
    QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#0a0b0d", light: "#ffffff" } })
      .then((svg) => { if (live) setQr(svg); }, () => {});
    return () => { live = false; };
  }, [code, link]);
  return qr;
}

export function CopyCardLink({ card, className }: { card: Linked; className: string }) {
  const [label, setLabel] = useState("Copy link");
  async function copy() {
    const url = cardUrl(card);
    if (!url) { setLabel("Not on this device"); return; }
    try { await navigator.clipboard.writeText(url); setLabel("Copied"); } catch { setLabel("Couldn’t copy"); }
    setTimeout(() => setLabel("Copy link"), 1800);
  }
  return <button type="button" onClick={() => void copy()} className={className}><span aria-live="polite">{label}</span></button>;
}

/** Saves the front and the QR side next to each other, ready to print, cut and fold. */
export function SaveCardButton({ card, qr, className }: { card: GiftCardView; qr: string; className: string }) {
  const sheet = useRef<HTMLDivElement>(null);
  const [label, setLabel] = useState("Save to print");
  async function save() {
    if (!sheet.current) return;
    setLabel("Saving…");
    try {
      const link = document.createElement("a");
      link.href = await toPng(sheet.current, { pixelRatio: 3 });
      link.download = "stockmix-card.png";
      link.click();
      setLabel("Save to print");
    } catch { setLabel("Couldn’t save. Try again"); }
  }
  return (
    <>
      <button type="button" onClick={() => void save()} disabled={!qr || label === "Saving…"} className={className}>{label}</button>
      <div aria-hidden className="pointer-events-none fixed left-0 top-0 -z-10 h-0 w-0 overflow-hidden">
        <div ref={sheet} className="flex w-[800px]" style={{ fontFamily: "var(--font-inter), system-ui, sans-serif" }}>
          <GiftCard card={card} side="back" qr={qr} flat />
          <GiftCard card={card} flat print />
        </div>
      </div>
    </>
  );
}

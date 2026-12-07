"use client";

import { toPng } from "html-to-image";
import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";
import { signedPct, usd } from "@/lib/format";
import { useStore } from "@/lib/store";
import { avatarColor, Mark } from "./nav";
import type { Index } from "@/lib/index-model";
import { IndexMark, Toggle } from "./ui";

/**
 * Share an index, your position in it, or a profile as an image card, after the trading apps' "Share position" sheets: a live
 * preview on the left, and on the right the card style, what to show, a caption, the profile photo, then Save image
 * with Copy text and Post beneath it.
 */
type Style = "signal" | "paper";

const STYLES: { id: Style; label: string; swatch: string }[] = [
  { id: "signal", label: "Mandate", swatch: "linear-gradient(135deg,#e5484d,#a3232b)" },
  { id: "paper", label: "Paper", swatch: "#ffffff" },
];

const THEME: Record<Style, { card: string; stub: string; text: string; muted: string; chip: string; dots: string; line: string; logoBg: string }> = {
  paper: {
    card: "linear-gradient(160deg, #ffffff 0%, #f4f5f7 100%)",
    stub: "#eef0f3",
    text: "#0a0b0d", muted: "#5b616e", chip: "rgb(10 11 13 / 0.07)", dots: "rgb(10 11 13 / 0.07)", line: "rgb(10 11 13 / 0.16)", logoBg: "#0a0b0d",
  },
  signal: {
    card: "radial-gradient(120% 90% at 100% 0%, #ff7b7f 0%, transparent 50%), linear-gradient(160deg, #e5484d 0%, #a3232b 100%)",
    stub: "linear-gradient(160deg, #a3232b 0%, #8a1a21 100%)",
    text: "#ffffff", muted: "rgb(255 255 255 / 0.75)", chip: "rgb(255 255 255 / 0.18)", dots: "rgb(255 255 255 / 0.12)", line: "rgb(255 255 255 / 0.3)", logoBg: "#ffffff",
  },
};

/** Cut a semicircle out of both corners on one edge, so the body and stub of the card meet like a torn receipt. */
const BITE = 11;
function notches(edge: "top" | "bottom"): CSSProperties {
  const y = edge === "top" ? "0" : "100%";
  const cut = (x: string) => `radial-gradient(circle ${BITE}px at ${x} ${y}, #0000 98%, #000)`;
  const mask = `${cut("0")} left / 51% 100% no-repeat, ${cut("100%")} right / 51% 100% no-repeat`;
  return { mask, WebkitMask: mask };
}

/** What is being shared: a position, an index, or a profile. */
export type ShareSubject = {
  kind: "position" | "index" | "profile";
  /** Whose card it is: shown at the top with their photo or initial. */
  handle: string;
  photo?: string | null;
  /** The row under the header: a mark, a name and a tag. */
  name: string;
  mark: ReactNode;
  tag: string;
  /** Where the card links: /i/<id> or /u/<handle>. */
  path: string;
  footer: string;
  figures?: ShareFigures;
  stats?: [string, string][];
};

export type ShareFigures = {
  /** Return shown big: the position's, or the index's over `period`. */
  change: number;
  /** Profit or loss in dollars, for a position. */
  pnl: number | null;
  from?: number;
  to?: number;
  fromLabel?: string;
  /** Said after the change in the post text, as in "over 30 days". */
  period?: string;
};

export function ShareDialog({ subject, onClose }: { subject: ShareSubject; onClose: () => void }) {
  const { figures, stats } = subject;
  const account = useStore((s) => s.account);
  const transact = useStore((s) => s.transact);
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [style, setStyle] = useState<Style>("signal");
  const [dollars, setDollars] = useState(true);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  // Open as a modal on mount. Unmounting removes the element, which ends the modal, so no cleanup is needed
  // (closing in a cleanup would fire onClose and unmount the dialog during React's dev double-mount).
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  const { handle } = subject;
  const mine = !!account && account.handle === handle;
  const photo = mine ? account.avatar ?? null : subject.photo ?? null;
  const link = typeof location === "undefined" ? subject.path : `${location.origin}${subject.path}`;
  const shortLink = link.replace(/^https?:\/\//, "");
  const hasDollars = figures?.pnl !== null && figures?.pnl !== undefined;
  const pnlText = hasDollars && dollars ? ` (${figures!.pnl! >= 0 ? "+" : "−"}${usd(Math.abs(figures!.pnl!))})` : "";
  const text = [
    caption.trim(),
    figures
      ? `${subject.name}: ${signedPct(figures.change)}${pnlText}${figures.period ? ` over ${figures.period}` : ""} on Mandate`
      : `${subject.name} on Mandate${stats?.length ? `: ${stats.map(([k, v]) => `${v} ${k.toLowerCase()}`).join(", ")}` : ""}`,
    link,
  ].filter(Boolean).join("\n");
  const t = THEME[style];

  async function saveImage() {
    if (!card.current) return;
    setBusy("save"); setNote("");
    try {
      const url = await toPng(card.current, { pixelRatio: 3, cacheBust: true });
      const a = document.createElement("a");
      a.href = url;
      a.download = `mandate-${subject.path.split("/").pop()}.png`;
      a.click();
    } catch {
      setNote("Couldn’t make the image. Try again.");
    } finally { setBusy(""); }
  }

  async function copyText() {
    try { await navigator.clipboard.writeText(text); setNote("Copied"); } catch { setNote("Couldn’t copy. Select the caption and copy it yourself."); }
    setTimeout(() => setNote(""), 1600);
  }

  function post() {
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  /** Squares and shrinks the photo to 160px in the browser, then saves it to the account. */
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    setBusy("photo"); setNote("");
    try {
      const bitmap = await createImageBitmap(chosen);
      const side = Math.min(bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 160;
      canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 160, 160);
      await transact({ action: "profile", avatar: canvas.toDataURL("image/jpeg", 0.82) });
    } catch {
      setNote("Couldn’t use that photo. Try a JPG or PNG.");
    } finally { setBusy(""); }
  }

  return (
    <dialog ref={dialog} onClose={onClose} onClick={(event) => { if (event.target === dialog.current) dialog.current?.close(); }}
      aria-labelledby="share-title"
      className="m-auto max-h-[100svh] w-full max-w-[1040px] overflow-hidden rounded-none border border-line bg-[#141519] p-0 text-ink backdrop:bg-black/70 sm:max-h-[92svh] sm:w-[calc(100%-32px)] sm:rounded-2xl">
      <div className="flex items-center justify-between border-b border-line px-5 py-4 sm:px-6">
        <h2 id="share-title" className="text-[18px] font-semibold">{subject.kind === "position" ? "Share position" : subject.kind === "profile" ? "Share profile" : "Share index"}</h2>
        <button type="button" onClick={() => dialog.current?.close()} aria-label="Close"
          className="grid h-9 w-9 place-items-center rounded-lg bg-tray text-ink-2 hover:text-ink">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>

      <div className="grid max-h-[calc(100svh-69px)] overflow-y-auto sm:max-h-[calc(92svh-69px)] md:grid-cols-[minmax(0,1fr)_350px]">
        {/* Preview */}
        <div className="grid place-items-center bg-paper px-4 py-8 sm:px-8 sm:py-12">
          <div ref={card} className="w-full max-w-[416px]" style={{ color: t.text, fontFamily: "var(--font-inter), system-ui, sans-serif" }}>
          <div className="relative overflow-hidden rounded-t-2xl" style={{ background: t.card, ...notches("bottom") }}>
            <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-3/5"
              style={{ backgroundImage: `radial-gradient(${t.dots} 1px, transparent 1.2px)`, backgroundSize: "14px 14px", maskImage: "linear-gradient(to left, black, transparent)", WebkitMaskImage: "linear-gradient(to left, black, transparent)" }} />
            <div className="relative px-6 pb-7 pt-6">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl text-[18px] font-bold uppercase text-white"
                  style={{ background: photo ? undefined : avatarColor(handle) }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- the user's own small data URL */}
                  {photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : handle.replace(/^member_/, "").slice(0, 1)}
                </span>
                <span className="truncate text-[18px] font-bold">@{handle}</span>
              </div>

              <div className="mt-7 flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-lg" style={{ background: t.chip }}>{subject.mark}</span>
                <span className="truncate text-[20px] font-bold">{subject.name}</span>
                <span className="shrink-0 rounded-md px-2 py-0.5 text-[12px] font-semibold" style={{ background: t.chip }}>{subject.tag}</span>
              </div>

              {figures && (
                <>
                  <p className="num mt-4 text-[64px] font-bold leading-none tracking-[-0.045em]">{signedPct(figures.change)}</p>
                  {hasDollars && dollars && (
                    <p className="num mt-3 text-[22px] font-semibold">{figures.pnl! >= 0 ? "+" : "−"}{usd(Math.abs(figures.pnl!))}</p>
                  )}
                  {figures.from !== undefined && figures.to !== undefined && (
                    <p className="num mt-4 flex items-center gap-2 text-[14px]" style={{ color: t.muted }}>
                      {figures.fromLabel} {usd(figures.from)}
                      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      <span style={{ color: t.text }}>{usd(figures.to)}</span>
                    </p>
                  )}
                </>
              )}
              {!!stats?.length && (
                <dl className={`grid grid-cols-3 gap-3 ${figures ? "mt-6" : "mt-7"}`}>
                  {stats.map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-[12px]" style={{ color: t.muted }}>{k}</dt>
                      <dd className={`num font-bold tracking-[-0.02em] ${figures ? "text-[20px]" : "text-[34px] leading-tight"}`}>{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {caption.trim() && <p className="mt-4 text-[15px] leading-snug" style={{ color: t.text }}>“{caption.trim()}”</p>}

            </div>
            {/* The perforation between the bites, like a receipt's tear line */}
            <span aria-hidden className="absolute inset-x-5 bottom-0 border-t-2 border-dashed" style={{ borderColor: t.line }} />
          </div>
          <div className="rounded-b-2xl px-6 pb-6 pt-5" style={{ background: t.stub, ...notches("top") }}>
              <div className="flex items-end justify-between gap-4">
                <span className="flex items-center gap-2 text-[17px] font-bold">
                  <span className="grid h-6 w-6 place-items-center rounded-full" style={{ background: t.logoBg, color: style === "paper" ? "#fff" : "#0a0b0d" }}><Mark size={13} /></span>
                  Mandate
                </span>
                <span className="min-w-0 text-right">
                  <span className="block text-[11px]" style={{ color: t.muted }}>{subject.footer}</span>
                  <span className="block truncate text-[13px] font-semibold">{shortLink}</span>
                </span>
              </div>
          </div>
          </div>
        </div>

        {/* Controls */}
        <div className="grid content-start gap-6 border-t border-line p-5 sm:p-6 md:border-l md:border-t-0">
          <fieldset>
            <legend className="mb-2.5 text-[13px] font-medium text-ink-2">Card style</legend>
            <div className="grid grid-cols-2 gap-2">
              {STYLES.map((s) => (
                <button key={s.id} type="button" aria-pressed={style === s.id} onClick={() => setStyle(s.id)}
                  className={`grid justify-items-center gap-2 rounded-xl border px-2 py-3 text-[13px] font-semibold transition-colors ${style === s.id ? "border-ink bg-tray" : "border-line hover:bg-tray/60"}`}>
                  <span className="h-6 w-10 rounded-md ring-1 ring-white/10" style={{ background: s.swatch }} />
                  {s.label}
                </button>
              ))}
            </div>
          </fieldset>

          {hasDollars && (
            <div>
              <p className="mb-2.5 text-[13px] font-medium text-ink-2">Show</p>
              <div className="flex items-center gap-3 rounded-xl border border-line px-3.5 py-3 text-[14px] font-semibold">
                <Toggle on={dollars} onChange={setDollars} label="Dollar amounts" />
                Dollar amounts
              </div>
            </div>
          )}

          <label className="grid gap-2.5">
            <span className="flex justify-between text-[13px] font-medium text-ink-2">Caption <span className="num text-ink-3">{caption.length} / 90</span></span>
            <textarea value={caption} maxLength={90} rows={3} onChange={(event) => setCaption(event.target.value)} placeholder="One line on why (optional)"
              className="resize-none rounded-xl border border-line bg-paper px-3.5 py-3 text-[14px] outline-none placeholder:text-ink-3 focus:border-brand" />
          </label>

          {mine && (
            <div>
              <p className="mb-2.5 text-[13px] font-medium text-ink-2">Profile photo</p>
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => void upload(event)} tabIndex={-1} />
              <button type="button" onClick={() => file.current?.click()} disabled={!!busy}
                className="rounded-xl border border-line px-4 py-2.5 text-[14px] font-semibold hover:bg-tray disabled:opacity-60">
                {busy === "photo" ? "Uploading…" : photo ? "Change photo" : "Upload photo"}
              </button>
            </div>
          )}

          <div className="grid gap-2.5">
            <button type="button" onClick={() => void saveImage()} disabled={!!busy}
              className="flex h-12 items-center justify-center gap-2 rounded-xl bg-brand text-[15px] font-semibold text-white hover:bg-brand-deep disabled:opacity-60">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
              {busy === "save" ? "Saving…" : "Save image"}
            </button>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => void copyText()}
                className="flex h-11 items-center justify-center gap-2 rounded-xl border border-line text-[14px] font-semibold hover:bg-tray">
                <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden><rect x="5" y="5" width="8.5" height="8.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M10.5 5V3.5A1 1 0 0 0 9.5 2.5h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1H5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
                Copy text
              </button>
              <button type="button" onClick={post}
                className="flex h-11 items-center justify-center gap-2 rounded-xl border border-line text-[14px] font-semibold hover:bg-tray">
                {/* X's official logo mark */}
                <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
                Post
              </button>
            </div>
            <p role="status" className="min-h-5 text-center text-[13px] text-ink-3">{note}</p>
          </div>
        </div>
      </div>
    </dialog>
  );
}

/** The subject for an index, or for your position in it when `position` is given. */
export function indexSubject(index: Index, weights: number[], handle: string, nav: number,
  position: { tokens: number; cost: number } | null, past: { change: number; from: number }): ShareSubject {
  const base = { handle, name: index.name, mark: <IndexMark weights={weights} hue={index.hue} size={22} />, path: `/i/${index.id}`, footer: "Buy this index" };
  if (position && position.tokens > 0 && position.cost > 0) {
    const value = position.tokens * nav;
    return { ...base, kind: "position", tag: "Holding",
      figures: { change: value / position.cost - 1, pnl: value - position.cost, from: position.cost / position.tokens, to: nav, fromLabel: "Avg cost" } };
  }
  return { ...base, kind: "index", tag: "30D", figures: { change: past.change, pnl: null, from: past.from, to: nav, fromLabel: "30 days ago", period: "30 days" } };
}

/** A profile: the return on everything held when there is one, then the creator's figures. */
export function profileSubject(handle: string, returns: { change: number; pnl: number } | null, stats: [string, string][]): ShareSubject {
  return {
    kind: "profile", handle, name: returns ? "Portfolio" : "Creator", tag: returns ? "All time" : "Mandate",
    mark: <Mark size={16} />, path: `/u/${encodeURIComponent(handle)}`, footer: "See my indexes",
    figures: returns ? { change: returns.change, pnl: returns.pnl } : undefined, stats,
  };
}

/** The Share button used on index and profile pages. */
export function ShareButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line px-3.5 text-[13px] font-semibold transition-colors hover:bg-tray">
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><path d="M8 10V2.5M5 5.5l3-3 3 3M3 9v4h10V9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      Share
    </button>
  );
}

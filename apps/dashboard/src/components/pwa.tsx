"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useStore } from "@/lib/store";
import { LIGHT_ONLY } from "./mode";
import { Mark } from "./nav";

/**
 * Installing Stockmix to the home screen. Chrome, Edge and Android hand us their install prompt
 * (`beforeinstallprompt`), so we show our own Install button. Safari on iPhone and iPad has no prompt a page can
 * trigger, so, like other web apps, we show the two taps it takes: Share, then Add to Home Screen.
 */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Pwa = { prompt: InstallEvent | null; installed: boolean; sheet: boolean };

const DISMISSED = "stockmix-install-dismissed";
const QUIET_DAYS = 14;
let state: Pwa = { prompt: null, installed: false, sheet: false };
const listeners = new Set<() => void>();
const set = (next: Partial<Pwa>) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
const SERVER: Pwa = { prompt: null, installed: false, sheet: false };
const usePwa = () => useSyncExternalStore(subscribe, () => state, () => SERVER);

/** Opened from the home screen (or as a desktop app), not in a browser tab. */
function standalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
/** Safari on iOS and iPadOS is the only browser that exposes `navigator.standalone`; it installs from the Share sheet. */
function appleShareInstall() {
  return "standalone" in navigator && !standalone();
}

export function openInstall() {
  if (state.prompt) void runPrompt();
  else set({ sheet: true });
}

async function runPrompt() {
  const event = state.prompt;
  if (!event) return;
  set({ prompt: null, sheet: false });
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === "accepted") set({ installed: true });
}

function quiet() {
  try { return Date.now() - Number(localStorage.getItem(DISMISSED) ?? 0) < QUIET_DAYS * 864e5; } catch { return false; }
}
function dismiss() {
  try { localStorage.setItem(DISMISSED, String(Date.now())); } catch {}
  set({ sheet: false });
}

/** Registers the service worker and listens for the browser's install events. Rendered once, in the root layout. */
export function PwaSetup() {
  useEffect(() => {
    if (standalone()) set({ installed: true });
    const onPrompt = (event: Event) => { event.preventDefault(); set({ prompt: event as InstallEvent }); };
    const onInstalled = () => set({ installed: true, prompt: null, sheet: false });
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    // Development reloads constantly; a worker caching build files there would serve stale code.
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  return <InstallSheet />;
}

/**
 * Offers to install once someone is signed in and using the app, a few seconds after they land, unless they
 * dismissed it in the last two weeks or already installed it. Never on sign-in, setup or the landing page.
 */
function InstallSheet() {
  const pwa = usePwa();
  const path = usePathname();
  const account = useStore((s) => s.account);
  const ready = useStore((s) => s.ready);
  const timer = useRef<number | undefined>(undefined);
  const eligible = ready && !!account && !LIGHT_ONLY.has(path) && path !== "/offline" && !pwa.installed;

  useEffect(() => {
    if (!eligible || pwa.sheet || quiet()) return;
    if (!pwa.prompt && !appleShareInstall()) return;
    timer.current = window.setTimeout(() => set({ sheet: true }), 4000);
    return () => window.clearTimeout(timer.current);
  }, [eligible, pwa.prompt, pwa.sheet]);

  if (!pwa.sheet || pwa.installed) return null;
  const apple = !pwa.prompt && appleShareInstall();
  return (
    <div role="dialog" aria-modal="false" aria-labelledby="install-title"
      className="fixed inset-x-3 bottom-[calc(68px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-[420px] rounded-2xl border border-line bg-panel p-4 text-ink shadow-[0_12px_40px_rgb(0_0_0/0.18)] lg:bottom-6 lg:left-auto lg:right-6 lg:mx-0">
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- the official app icon, as the home screen will show it */}
        <img src="/pwa/icon-192.png" alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-[12px]" />
        <div className="min-w-0 flex-1">
          <h2 id="install-title" className="text-[15px] font-semibold">Install Stockmix</h2>
          <p className="mt-0.5 text-[13px] leading-snug text-ink-3">
            {apple ? "Add it to your Home Screen to open it full screen, like an app." : "Open it from your home screen, full screen, in one tap."}
          </p>
        </div>
        <button type="button" onClick={dismiss} aria-label="Not now"
          className="-mr-1 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-tray hover:text-ink">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
        </button>
      </div>
      {apple ? (
        <ol className="mt-3 grid gap-2 rounded-xl bg-tray p-3 text-[14px]">
          <li className="flex items-center gap-2.5">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-panel text-[12px] font-semibold">1</span>
            <span className="flex flex-wrap items-center gap-1.5">Tap <ShareGlyph /> <b className="font-semibold">Share</b> in the browser bar</span>
          </li>
          <li className="flex items-center gap-2.5">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-panel text-[12px] font-semibold">2</span>
            <span className="flex flex-wrap items-center gap-1.5">Choose <AddGlyph /> <b className="font-semibold">Add to Home Screen</b></span>
          </li>
        </ol>
      ) : (
        <button type="button" onClick={() => void runPrompt()}
          className="mt-3 h-11 w-full rounded-full bg-brand text-[14px] font-semibold text-white hover:bg-brand-deep active:scale-[0.98]">Install</button>
      )}
    </div>
  );
}

/** A row for Profile, so installing stays possible after the offer is dismissed. */
export function InstallRow() {
  const pwa = usePwa();
  const supported = useSyncExternalStore(subscribe, () => !!state.prompt || appleShareInstall(), () => false);
  if (pwa.installed) return <Line label="Stockmix app" value="Installed on this device." />;
  if (!supported) return <Line label="Stockmix app" value="Install from your browser’s menu: Install app, or Add to Home Screen." />;
  return (
    <Line label="Stockmix app" value="Open it from your home screen, full screen.">
      <button type="button" onClick={openInstall}
        className="grid h-10 shrink-0 place-items-center rounded-full bg-tray px-4 text-[13px] font-semibold hover:bg-tray-hover">Install</button>
    </Line>
  );
}

function Line({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-6 py-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-brand text-white"><Mark size={18} /></span>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold">{label}</p>
          <p className="text-[14px] text-ink-3">{value}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

/** Reload button for the offline screen. */
export function RetryButton() {
  return (
    <button type="button" onClick={() => location.reload()}
      className="mt-3 h-11 rounded-full bg-brand px-6 text-[14px] font-semibold text-white hover:bg-brand-deep active:scale-[0.98]">Try again</button>
  );
}

/** iOS's Share symbol: a box with an arrow out of the top. */
function ShareGlyph() {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#0a84ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3v12M8 7l4-4 4 4" /><path d="M6 11H5v10h14V11h-1" /></svg>;
}
/** iOS's Add to Home Screen symbol: a plus in a rounded square. */
function AddGlyph() {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M12 8v8M8 12h8" /></svg>;
}

"use client";

import { useRouter } from "next/navigation";
import { useSyncExternalStore, type MouseEvent } from "react";

/**
 * One dark app with two sections, after Coinbase Advanced: Invest (portfolio, markets, orders) and Creator (studio,
 * your indexes, earnings). The section is `data-mode` on <html> and only changes the navigation; the palette is
 * `data-theme="dark"` on every app page. The landing and sign-in pages keep their own light design.
 */
export type Mode = "invest" | "creator";

const KEY = "mandate-mode";
const EVENT = "mandate-mode";

/** Pages that belong to one section. Others keep whichever section the visitor was last in. */
export function modeForPath(path: string): Mode | null {
  if (path === "/creator" || path.startsWith("/creator/") || path === "/create") return "creator";
  if (path === "/portfolio" || path === "/orders" || path === "/transfer") return "invest";
  return null;
}

/** Pages with their own fixed light design. */
export const LIGHT_ONLY = new Set(["/", "/account"]);

/** Inline script for <head>: sets theme and section before first paint so the app never flashes white. */
export const MODE_BOOT = `(function(){try{var p=location.pathname,d=document.documentElement;
if(p==="/"||p==="/account")return;
d.dataset.theme="dark";
var m=(p==="/create"||p==="/creator"||p.indexOf("/creator/")===0)?"creator":(p==="/portfolio"||p==="/orders"||p==="/transfer")?"invest":localStorage.getItem("${KEY}");
if(m==="creator")d.dataset.mode="creator";}catch(e){}})();`;

function read(): Mode {
  return typeof document !== "undefined" && document.documentElement.dataset.mode === "creator" ? "creator" : "invest";
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

export function useMode(): Mode {
  return useSyncExternalStore(subscribe, read, () => "invest");
}

/** Sets the section and the theme for `path`. */
export function applyMode(mode: Mode, path: string, remember = true) {
  const root = document.documentElement;
  if (LIGHT_ONLY.has(path)) delete root.dataset.theme;
  else root.dataset.theme = "dark";
  if (mode === "creator") root.dataset.mode = "creator";
  else delete root.dataset.mode;
  if (remember) try { localStorage.setItem(KEY, mode); } catch {}
  window.dispatchEvent(new Event(EVENT));
}

/** Resolves once the client router has committed `href` (or after a timeout), plus a frame for paint. */
function arrived(href: string) {
  return new Promise<void>((resolve) => {
    const start = performance.now();
    const check = () => {
      if (location.pathname === href || performance.now() - start > 2000) requestAnimationFrame(() => resolve());
      else requestAnimationFrame(check);
    };
    check();
  });
}

/**
 * Moves between Invest and Creator with a circle that grows from (x, y) and reveals the other section's page.
 * Uses the View Transitions API, so the old page stays on screen until the new one has rendered; elsewhere an
 * expanding layer covers the swap.
 */
export function switchSection(next: Mode, href: string, navigate: (href: string) => void, x: number, y: number) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const go = async () => { applyMode(next, href); navigate(href); await arrived(href); };
  if (reduce) { void go(); return; }

  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const frames = [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`];
  const timing = { duration: 640, easing: "cubic-bezier(0.7, 0, 0.25, 1)" };

  const doc = document as Document & { startViewTransition?: (update: () => Promise<void>) => { ready: Promise<void> } };
  if (doc.startViewTransition) {
    doc.startViewTransition(go).ready.then(() => {
      document.documentElement.animate({ clipPath: frames }, { ...timing, pseudoElement: "::view-transition-new(root)" });
    }).catch(() => {});
    return;
  }

  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = "position:fixed;inset:0;z-index:9999;pointer-events:none;background:#1e2025";
  document.body.appendChild(layer);
  layer.animate({ clipPath: frames }, timing).finished.then(async () => {
    await go();
    layer.animate({ opacity: [1, 0] }, { duration: 260 }).finished.then(() => layer.remove());
  });
}

/** The Creator switch at the foot of the rail, like Coinbase's Advanced toggle. On goes to the studio, off to the portfolio. */
export function ModeToggle({ className = "" }: { className?: string }) {
  const mode = useMode();
  const router = useRouter();
  const on = mode === "creator";
  const toggle = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const href = on ? "/portfolio" : "/creator";
    router.prefetch(href);
    switchSection(on ? "invest" : "creator", href, router.push, event.clientX || box.left + box.width / 2, event.clientY || box.top + box.height / 2);
  };
  return (
    <button type="button" role="switch" aria-checked={on} aria-label="Creator mode" onClick={toggle}
      className={`flex flex-col items-center gap-1.5 text-[11px] font-medium text-ink-3 hover:text-ink ${className}`}>
      <CreatorIcon />
      Creator
      <span className={`relative h-[18px] w-8 rounded-full transition-colors ${on ? "bg-brand" : "bg-tray"}`}>
        <span className={`absolute left-[2px] top-[2px] h-[14px] w-[14px] rounded-full bg-white transition-transform ${on ? "translate-x-[14px]" : ""}`} />
      </span>
    </button>
  );
}

function CreatorIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
    </svg>
  );
}

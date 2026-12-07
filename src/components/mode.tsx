"use client";

import { useRouter } from "next/navigation";
import { useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";

/**
 * Two modes, one platform: Invest (light) and Creator (dark). The mode is an attribute on <html>, so every
 * colour token swaps at once. Switching grows the new palette as a circle from the point that was pressed.
 */
export type Mode = "invest" | "creator";

const KEY = "mandate-mode";
const EVENT = "mandate-mode";

/** Pages that always use one mode. Others keep whichever mode the visitor was last in. */
export function modeForPath(path: string): Mode | null {
  if (path === "/creator" || path.startsWith("/creator/") || path === "/create") return "creator";
  if (path === "/portfolio") return "invest";
  return null;
}

/** Pages with their own fixed light design. They never take Creator mode. */
export const LIGHT_ONLY = new Set(["/", "/account"]);

/** Inline script for <head>: sets the mode before first paint so a dark page never flashes white. */
export const MODE_BOOT = `(function(){try{var p=location.pathname,d=document.documentElement;
if(p==="/"||p==="/account")return;
var m=(p==="/create"||p==="/creator"||p.indexOf("/creator/")===0)?"creator":p==="/portfolio"?"invest":localStorage.getItem("${KEY}");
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

/** Sets the attribute without animation, for page loads and light-only pages. */
export function applyMode(mode: Mode, remember = true) {
  const root = document.documentElement;
  if (mode === "creator") root.dataset.mode = "creator";
  else delete root.dataset.mode;
  if (remember) try { localStorage.setItem(KEY, mode); } catch {}
  window.dispatchEvent(new Event(EVENT));
}

/**
 * Switches mode with the circular reveal starting at (x, y), then runs `after` (usually a navigation).
 * Uses the View Transitions API where available and an expanding overlay otherwise.
 */
export function switchMode(next: Mode, x: number, y: number, after?: () => void) {
  if (read() === next) { after?.(); return; }
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) { applyMode(next); after?.(); return; }

  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const frames = [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`];
  const timing = { duration: 720, easing: "cubic-bezier(0.7, 0, 0.25, 1)" };

  const doc = document as Document & { startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> } };
  if (doc.startViewTransition) {
    const transition = doc.startViewTransition(() => applyMode(next));
    transition.ready.then(() => {
      document.documentElement.animate({ clipPath: frames }, { ...timing, pseudoElement: "::view-transition-new(root)" });
    }).catch(() => {});
    transition.finished.finally(() => after?.());
    return;
  }

  // Fallback: a full-screen layer in the new page colour grows from the click, then the mode flips under it.
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = `position:fixed;inset:0;z-index:9999;pointer-events:none;background:${next === "creator" ? "#0c0a0b" : "#fff"}`;
  document.body.appendChild(layer);
  layer.animate({ clipPath: frames }, timing).finished.then(() => {
    applyMode(next);
    after?.();
    layer.animate({ opacity: [1, 0] }, { duration: 260 }).finished.then(() => layer.remove());
  });
}

/** A link that, when it leads into the other mode, plays the reveal from where it was pressed before navigating. */
export function ModeLink({ href, className, children, ...rest }: { href: string; className?: string; children: ReactNode; "aria-current"?: "page" }) {
  const router = useRouter();
  const target = modeForPath(href);
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!target || target === read() || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || box.left + box.width / 2;
    const y = event.clientY || box.top + box.height / 2;
    router.prefetch(href);
    switchMode(target, x, y, () => router.push(href));
  };
  return <Link href={href} className={className} onClick={onClick} {...rest}>{children}</Link>;
}

/** The Invest / Creator switch in the header. */
export function ModeSwitch({ className = "" }: { className?: string }) {
  const mode = useMode();
  const router = useRouter();
  const go = (next: Mode, event: MouseEvent<HTMLButtonElement>) => {
    if (next === mode) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || box.left + box.width / 2;
    const y = event.clientY || box.top + box.height / 2;
    const href = next === "creator" ? "/creator" : "/portfolio";
    router.prefetch(href);
    switchMode(next, x, y, () => router.push(href));
  };
  return (
    <div role="group" aria-label="Mode" className={`flex rounded-full bg-tray p-0.5 text-[12.5px] font-semibold ${className}`}>
      {(["invest", "creator"] as const).map((m) => (
        <button key={m} type="button" aria-pressed={mode === m} onClick={(e) => go(m, e)}
          className={`rounded-full px-3 py-1.5 transition-colors ${mode === m ? (m === "creator" ? "bg-brand text-white" : "bg-panel text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]") : "text-ink-3 hover:text-ink"}`}>
          {m === "invest" ? "Invest" : "Creator"}
        </button>
      ))}
    </div>
  );
}

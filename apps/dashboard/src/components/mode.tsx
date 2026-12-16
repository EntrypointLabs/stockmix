"use client";

import { useRouter } from "next/navigation";
import { useSyncExternalStore, type MouseEvent } from "react";
import { flushSync } from "react-dom";

/**
 * One app with two sections, after Coinbase Advanced: Invest (portfolio, markets, orders) is light and Creator
 * (studio, your indexes, earnings) is dark, so it is always obvious which side you are on. The section is
 * `data-mode` on <html> and picks the navigation; `data-theme` follows it. The landing and sign-in pages keep
 * their own light design and carry no `data-theme`.
 */
export type Mode = "invest" | "creator";

const KEY = "mandate-mode";
const EVENT = "mandate-mode";

/** Pages that belong to one section. Others keep whichever section the visitor was last in. */
export function modeForPath(path: string): Mode | null {
  if (path === "/creator" || path.startsWith("/creator/") || path === "/create") return "creator";
  if (path === "/portfolio" || path === "/orders" || path === "/feed" || path === "/transfer" || path === "/cards" || path.startsWith("/cards/") || path === "/solana") return "invest";
  return null;
}

/** Pages with their own fixed light design. */
const LIGHT_ONLY = new Set(["/", "/account", "/welcome", "/offline"]);
/** True on pages with no app shell: the landing, sign-in, setup, and an opened gift card. */
export const isLightOnly = (path: string) => LIGHT_ONLY.has(path) || path.startsWith("/c/");

/** Inline script for <head>: sets section and theme before first paint so a Creator page never flashes white. */
export const MODE_BOOT = `(function(){try{var p=location.pathname,d=document.documentElement;
if(p==="/"||p==="/account"||p==="/welcome"||p==="/offline"||p.indexOf("/c/")===0)return;
var m=(p==="/create"||p==="/creator"||p.indexOf("/creator/")===0)?"creator":(p==="/portfolio"||p==="/orders"||p==="/feed"||p==="/transfer"||p==="/cards"||p.indexOf("/cards/")===0||p==="/solana")?"invest":localStorage.getItem("${KEY}");
if(m==="creator"){d.dataset.mode="creator";d.dataset.theme="dark";}else d.dataset.theme="light";}catch(e){}})();`;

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
  if (isLightOnly(path)) delete root.dataset.theme;
  else root.dataset.theme = mode === "creator" ? "dark" : "light";
  if (mode === "creator") root.dataset.mode = "creator";
  else delete root.dataset.mode;
  // The browser bar and the installed app's status bar take this colour, so it follows the page surface.
  const bar = !isLightOnly(path) && mode === "creator" ? "#0a0b0d" : "#ffffff";
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", bar));
  if (remember) try { localStorage.setItem(KEY, mode); } catch {}
  window.dispatchEvent(new Event(EVENT));
}

const PAPER: Record<Mode, string> = { invest: "#fff", creator: "#0a0b0d" };

/**
 * Moves between Invest and Creator: the other section's palette grows as a circle from (x, y) while the page
 * loads behind it. The palette and navigation swap in the same frame as the press and never wait for the
 * route; a view transition freezes the page until its update finishes, so the navigation must stay outside it.
 */
export function switchSection(next: Mode, href: string, navigate: (href: string) => void, x: number, y: number) {
  const swap = () => flushSync(() => applyMode(next, href));
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { swap(); navigate(href); return; }

  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const frames = [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`];
  const timing = { duration: 560, easing: "cubic-bezier(0.7, 0, 0.25, 1)" };

  const doc = document as Document & { startViewTransition?: (update: () => void) => { ready: Promise<void> } };
  if (doc.startViewTransition) {
    doc.startViewTransition(() => { swap(); navigate(href); }).ready.then(() => {
      document.documentElement.animate({ clipPath: frames }, { ...timing, pseudoElement: "::view-transition-new(root)" });
    }).catch(() => {});
    return;
  }

  navigate(href);
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = `position:fixed;inset:0;z-index:9999;pointer-events:none;background:${PAPER[next]}`;
  document.body.appendChild(layer);
  layer.animate({ clipPath: frames }, timing).finished.then(() => {
    swap();
    layer.animate({ opacity: [1, 0] }, { duration: 200 }).finished.then(() => layer.remove());
  });
}

const SECTIONS: { mode: Mode; label: string; href: string }[] = [
  { mode: "invest", label: "Invest", href: "/portfolio" },
  { mode: "creator", label: "Creator", href: "/creator" },
];

/**
 * Both sections side by side with the current one filled, so the two sides and where you are are visible at once.
 * It stacks in the rail's foot on desktop and sits in the top bar on phones.
 */
export function ModeSwitch({ variant, className = "" }: { variant: "rail" | "bar"; className?: string }) {
  const mode = useMode();
  const router = useRouter();
  const choose = (next: (typeof SECTIONS)[number]) => (event: MouseEvent<HTMLButtonElement>) => {
    if (next.mode === mode) return;
    const box = event.currentTarget.getBoundingClientRect();
    switchSection(next.mode, next.href, router.push, event.clientX || box.left + box.width / 2, event.clientY || box.top + box.height / 2);
  };
  const layout = variant === "rail" ? "w-[64px] flex-col rounded-2xl" : "rounded-full";
  const size = variant === "rail" ? "h-8 w-full text-[12px]" : "h-8 px-3.5 text-[13px]";
  return (
    <div role="radiogroup" aria-label="Section" className={`flex gap-0.5 bg-tray p-0.5 ${layout} ${className}`}>
      {SECTIONS.map((section) => {
        const on = section.mode === mode;
        return (
          <button key={section.mode} type="button" role="radio" aria-checked={on} onClick={choose(section)}
            onPointerEnter={() => { if (!on) router.prefetch(section.href); }}
            className={`grid place-items-center rounded-full font-semibold transition-colors ${size} ${on ? "bg-brand text-white" : "text-ink-2 hover:text-ink"}`}>
            {section.label}
          </button>
        );
      })}
    </div>
  );
}

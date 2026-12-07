"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useStore } from "@/lib/store";
import { applyMode, LIGHT_ONLY, ModeLink, ModeSwitch, modeForPath, useMode } from "./mode";

const INVEST_LINKS = [
  { href: "/explore", label: "Explore" },
  { href: "/portfolio", label: "Portfolio" },
];
const CREATOR_LINKS = [
  { href: "/creator", label: "Studio" },
  { href: "/create", label: "New index" },
  { href: "/explore", label: "Explore" },
];

/** Keeps <html data-mode> in step with the page: fixed pages set it, others keep the last mode. */
function useModeSync(path: string) {
  useEffect(() => {
    if (LIGHT_ONLY.has(path)) { applyMode("invest", false); return; }
    const fixed = modeForPath(path);
    if (fixed) { applyMode(fixed); return; }
    let saved: string | null = null;
    try { saved = localStorage.getItem("mandate-mode"); } catch {}
    applyMode(saved === "creator" ? "creator" : "invest", false);
  }, [path]);
}

export function Nav() {
  const path = usePathname();
  const account = useStore((state) => state.account);
  const refresh = useStore((state) => state.refresh);
  const mode = useMode();
  useModeSync(path);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh, path]);

  if (LIGHT_ONLY.has(path)) return null;
  const creator = mode === "creator";
  const links = creator ? CREATOR_LINKS : INVEST_LINKS;
  const active = (href: string) => path === href || (href !== "/explore" && path.startsWith(`${href}/`));

  return (
    <header className={creator ? "border-b border-line bg-panel" : ""}>
      <div className={`mx-auto flex w-full flex-wrap items-center justify-between px-5 sm:px-8 ${creator ? "max-w-[1360px] py-3" : "max-w-[1180px] py-4"}`}>
        <div className="flex items-center gap-5">
          <Link href={account ? (creator ? "/creator" : "/explore") : "/"} className="flex items-center gap-2 text-[20px] font-bold tracking-[-0.03em]">
            <Mark />
            Mandate
            {creator && <span className="rounded-md bg-brand-wash px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-brand">Creator</span>}
          </Link>
          <nav aria-label="Main navigation" className="hidden items-center gap-1 text-[14px] font-medium md:flex">
            {links.map((l) => (
              <ModeLink key={l.href} href={l.href} aria-current={active(l.href) ? "page" : undefined}
                className={`px-3 py-2 transition-colors ${active(l.href) ? "text-ink shadow-[inset_0_-2px_0_var(--brand)]" : "text-ink-2 hover:text-ink"}`}>
                {l.label}
              </ModeLink>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <ModeSwitch className="hidden sm:flex" />
          <ModeLink href={account ? "/portfolio" : "/account"} className="max-w-[92px] truncate rounded-full px-3 py-2 text-[13px] font-semibold hover:bg-tray sm:max-w-40">
            {account ? `@${account.handle}` : "Log in"}
          </ModeLink>
        </div>
        <div className="-mx-1 mt-3 flex w-[calc(100%+8px)] items-center justify-between gap-2 md:hidden">
          <nav aria-label="Sections" className="flex gap-0.5 overflow-x-auto text-sm">
            {links.map((item) => <ModeLink key={item.href} href={item.href}
              aria-current={active(item.href) ? "page" : undefined}
              className={`whitespace-nowrap px-2.5 py-1.5 font-medium ${active(item.href) ? "text-ink shadow-[inset_0_-2px_0_var(--brand)]" : "text-ink-2"}`}>{item.label}</ModeLink>)}
          </nav>
          <ModeSwitch className="sm:hidden" />
        </div>
      </div>
    </header>
  );
}

export function Mark() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
      <circle cx="5.2" cy="5.2" r="4.2" fill="currentColor" />
      <circle cx="14.8" cy="5.2" r="4.2" fill="currentColor" />
      <circle cx="5.2" cy="14.8" r="4.2" fill="currentColor" />
      <circle cx="14.8" cy="14.8" r="4.2" style={{ fill: "var(--brand)" }} />
    </svg>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useStore } from "@/lib/store";
import { applyMode, LIGHT_ONLY, ModeLink, ModeSwitch, modeForPath, useMode } from "./mode";

/**
 * The app shell, after Coinbase's web app: a left sidebar on desktop, a top bar with the page title and the
 * account avatar, and a bottom tab bar on phones (as in Robinhood and Cash App).
 */
type Item = { href: string; label: string; icon: ReactNode };

const INVEST: Item[] = [
  { href: "/portfolio", label: "Home", icon: <HomeIcon /> },
  { href: "/explore", label: "Explore", icon: <CompassIcon /> },
];
const CREATOR: Item[] = [
  { href: "/creator", label: "Studio", icon: <ChartIcon /> },
  { href: "/create", label: "New index", icon: <PlusIcon /> },
  { href: "/explore", label: "Explore", icon: <CompassIcon /> },
];

export const SIDEBAR = "lg:pl-[240px]";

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

function title(path: string) {
  if (path === "/portfolio") return "Home";
  if (path === "/explore") return "Explore";
  if (path === "/creator") return "Studio";
  if (path === "/create") return "New index";
  if (path === "/profile") return "Profile";
  if (path.startsWith("/i/")) return "Index";
  if (path.startsWith("/u/")) return "Creator";
  if (path === "/terms") return "Terms";
  if (path === "/privacy") return "Privacy";
  return "";
}

export function Nav() {
  const path = usePathname();
  const account = useStore((state) => state.account);
  const refresh = useStore((state) => state.refresh);
  const creator = useMode() === "creator";
  useModeSync(path);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh, path]);

  if (LIGHT_ONLY.has(path)) return null;
  const items = creator ? CREATOR : INVEST;
  const active = (href: string) => path === href || (href !== "/explore" && path.startsWith(`${href}/`));
  const heading = title(path);

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[240px] flex-col border-r border-line bg-panel lg:flex">
        <Link href={account ? (creator ? "/creator" : "/portfolio") : "/"} className="flex h-16 items-center gap-2 px-6 text-[20px] font-bold tracking-[-0.03em]">
          <Mark />Mandate
          {creator && <span className="rounded-md bg-brand-wash px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.08em] text-brand">Creator</span>}
        </Link>
        <nav aria-label="Main navigation" className="mt-2 grid gap-1 px-3 text-[15px] font-semibold">
          {items.map((item) => (
            <ModeLink key={item.href} href={item.href} aria-current={active(item.href) ? "page" : undefined}
              className={`flex items-center gap-3 rounded-full px-4 py-2.5 transition-colors ${active(item.href) ? "bg-brand-wash text-brand" : "text-ink hover:bg-tray"}`}>
              {item.icon}{item.label}
            </ModeLink>
          ))}
        </nav>
        <div className="mt-auto grid gap-4 px-6 pb-6">
          <ModeSwitch className="w-full [&>button]:flex-1" />
          <p className="text-[12px] text-ink-3">
            <Link href="/terms" className="hover:text-ink">Terms</Link> · <Link href="/privacy" className="hover:text-ink">Privacy</Link>
          </p>
        </div>
      </aside>

      {/* Top bar */}
      <header className={`sticky top-0 z-20 border-b border-line bg-paper/90 backdrop-blur ${SIDEBAR}`}>
        <div className="flex h-16 items-center justify-between gap-3 px-5 sm:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <Link href={account ? (creator ? "/creator" : "/portfolio") : "/"} aria-label="Mandate home" className="lg:hidden"><Mark /></Link>
            <p className="truncate text-[22px] font-bold tracking-[-0.02em]">{heading}</p>
            {creator && <span className="rounded-md bg-brand-wash px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.08em] text-brand lg:hidden">Creator</span>}
          </div>
          <div className="flex items-center gap-2">
            <ModeSwitch className="lg:hidden" />
            {account ? (
              <Link href="/profile" aria-label={`Profile, @${account.handle}`}
                className={`grid h-9 w-9 place-items-center rounded-full text-[14px] font-bold uppercase text-white ${path === "/profile" ? "ring-2 ring-brand ring-offset-2 ring-offset-paper" : ""}`}
                style={{ background: avatarColor(account.handle) }}>
                {account.handle.replace(/^member_/, "").slice(0, 1)}
              </Link>
            ) : (
              <Link href={`/account?next=${encodeURIComponent(path)}`} className="rounded-full bg-brand px-4 py-2 text-[13px] font-semibold text-white hover:bg-brand-deep">Sign in</Link>
            )}
          </div>
        </div>
      </header>

      {/* Phone tab bar. Index pages hide it for their own Buy/Sell bar, as Robinhood does on a stock page. */}
      {!path.startsWith("/i/") && (
        <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
          {[...items, ...(account ? [{ href: "/profile", label: "Profile", icon: <UserIcon /> }] : [])].map((item) => (
            <ModeLink key={item.href} href={item.href} aria-current={active(item.href) ? "page" : undefined}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${active(item.href) ? "text-brand" : "text-ink-3"}`}>
              {item.icon}{item.label}
            </ModeLink>
          ))}
        </nav>
      )}
    </>
  );
}

/** A stable colour per username for the avatar, like Coinbase's initial avatars. */
export function avatarColor(handle: string) {
  let hash = 0;
  for (const char of handle) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return `oklch(0.55 0.14 ${hash})`;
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

const icon = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
function HomeIcon() { return <svg {...icon}><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /></svg>; }
function CompassIcon() { return <svg {...icon}><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></svg>; }
function ChartIcon() { return <svg {...icon}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>; }
function PlusIcon() { return <svg {...icon}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></svg>; }
function UserIcon() { return <svg {...icon}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>; }

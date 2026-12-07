"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type MouseEvent, type ReactNode } from "react";
import { useStore } from "@/lib/store";
import { applyMode, LIGHT_ONLY, ModeToggle, modeForPath, switchSection, useMode } from "./mode";
import { Skeleton } from "./ui";
import { MOONCAP } from "@mandate/brand";

/**
 * The app shell, after Coinbase Advanced: a narrow icon rail (icon over label) with the Creator switch at its foot,
 * a top bar with the page title, Transfer and the avatar, and a bottom tab bar on phones.
 */
type Item = { href: string; label: string; icon: ReactNode };

const INVEST: Item[] = [
  { href: "/portfolio", label: "Portfolio", icon: <PieIcon /> },
  { href: "/explore", label: "Markets", icon: <BarsIcon /> },
  { href: "/orders", label: "Orders", icon: <ListIcon /> },
];
const CREATOR: Item[] = [
  { href: "/creator", label: "Studio", icon: <ChartIcon /> },
  { href: "/create", label: "New index", icon: <PlusIcon /> },
  { href: "/explore", label: "Markets", icon: <BarsIcon /> },
];

export const SIDEBAR = "lg:pl-[80px]";

/** Keeps theme and section in step with the page: section pages set the section, others keep the last one. */
function useModeSync(path: string) {
  useEffect(() => {
    const fixed = modeForPath(path);
    if (fixed) { applyMode(fixed, path); return; }
    let saved: string | null = null;
    try { saved = localStorage.getItem("mandate-mode"); } catch {}
    applyMode(saved === "creator" ? "creator" : "invest", path, false);
  }, [path]);
}

function title(path: string, indexName?: string) {
  if (path === "/portfolio") return "Portfolio";
  if (path === "/explore") return "Markets";
  if (path === "/orders") return "Orders";
  if (path === "/transfer") return "Transfer";
  if (path === "/creator") return "Studio";
  if (path === "/create") return "New index";
  if (path === "/profile") return "Profile";
  if (path.startsWith("/i/")) return indexName ?? "Index";
  if (path.startsWith("/u/")) return `@${decodeURIComponent(path.slice(3))}`;
  if (path === "/terms") return "Terms";
  if (path === "/privacy") return "Privacy";
  return "Not found";
}

export function Nav() {
  const path = usePathname();
  const account = useStore((state) => state.account);
  const ready = useStore((state) => state.ready);
  const router = useRouter();
  const refresh = useStore((state) => state.refresh);
  const creator = useMode() === "creator";
  const indexName = useStore((state) => path.startsWith("/i/") ? state.indexes.find((index) => index.id === decodeURIComponent(path.slice(3)))?.name : undefined);
  useModeSync(path);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh, path]);

  // A new account that left setup half-way finishes it before using the app. Terms and Privacy stay readable.
  const setupPending = ready && account?.onboarded === false && !LIGHT_ONLY.has(path) && path !== "/terms" && path !== "/privacy";
  useEffect(() => {
    if (setupPending) router.replace(`/welcome?next=${encodeURIComponent(path)}`);
  }, [setupPending, router, path]);

  if (LIGHT_ONLY.has(path)) return null;
  const items = creator ? CREATOR : INVEST;
  const active = (href: string) => path === href || (href !== "/explore" && path.startsWith(`${href}/`));
  const home = account ? (creator ? "/creator" : "/portfolio") : "/explore";

  return (
    <>
      {/* Desktop icon rail */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[80px] flex-col items-center border-r border-line bg-paper lg:flex">
        <Link href={home} aria-label="Stockmix home" className="grid h-[60px] w-full place-items-center"><Logo /></Link>
        <nav aria-label="Main navigation" className="mt-1 grid w-full gap-1 px-2">
          {items.map((item) => {
            const on = active(item.href);
            return (
              <Link key={item.href} href={item.href} aria-current={on ? "page" : undefined}
                className={`flex flex-col items-center gap-1 rounded-xl py-2.5 text-[11px] font-medium transition-colors ${on ? "bg-tray text-ink [&>svg]:text-brand" : "text-ink-3 hover:bg-tray/60 hover:text-ink"}`}>
                {item.icon}{item.label}
              </Link>
            );
          })}
        </nav>
        <ModeToggle className="mb-5 mt-auto" />
      </aside>

      {/* Top bar: title, plus Transfer and the avatar */}
      <header className={`sticky top-0 z-20 border-b border-line bg-paper pt-[env(safe-area-inset-top)] ${SIDEBAR}`}>
        <div className="flex h-[60px] items-center justify-between gap-3 px-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <Link href={home} aria-label="Stockmix home" className="lg:hidden"><Logo /></Link>
            <p className="truncate text-[20px] font-semibold tracking-[-0.01em]">{title(path, indexName)}</p>
          </div>
          <div className="flex items-center gap-2.5">
            {!ready ? (
              <>
                <Skeleton className="h-9 w-[92px] rounded-full" />
                <Skeleton className="h-9 w-9 rounded-full" />
              </>
            ) : account ? (
              <>
                <Link href="/transfer" className={`grid h-10 place-items-center rounded-full px-4 text-[14px] font-semibold transition-colors ${path === "/transfer" ? "bg-ink text-paper" : "bg-tray text-ink hover:bg-tray-hover"}`} aria-current={path === "/transfer" ? "page" : undefined}>Transfer</Link>
                <Avatar handle={account.handle} photo={account.avatar} current={path === "/profile"} />
              </>
            ) : (
              <Link href={`/account?next=${encodeURIComponent(path)}`} className="rounded-full bg-brand px-4 py-2 text-[14px] font-semibold text-white hover:bg-brand-deep">Sign in</Link>
            )}
          </div>
        </div>
      </header>

      {/* Phone tab bar. On index pages the Buy/Sell bar docks above it. */}
      {(
        <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden">
          {[...items, creator ? { href: "/portfolio", label: "Invest", icon: <SwapIcon /> } : { href: "/creator", label: "Creator", icon: <StarIcon /> }].map((item, i) => {
            const on = i < items.length && active(item.href);
            return (
              <Link key={`${item.href}-${i}`} href={item.href} aria-current={on ? "page" : undefined}
                onClick={i < items.length ? undefined : (event: MouseEvent<HTMLAnchorElement>) => {
                  // The section switch plays the same circular reveal as the rail toggle.
                  event.preventDefault();
                  const box = event.currentTarget.getBoundingClientRect();
                  switchSection(creator ? "invest" : "creator", item.href, router.push, box.left + box.width / 2, box.top + box.height / 2);
                }}
                className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${on ? "text-ink [&>svg]:text-brand" : "text-ink-3"}`}>
                {item.icon}{item.label}
              </Link>
            );
          })}
        </nav>
      )}
    </>
  );
}

/** The account circle: the profile photo, or the first letter of the username on a colour of its own. */
export function Avatar({ handle, photo, size = 36, current = false }: { handle: string; photo?: string | null; size?: number; current?: boolean }) {
  const ring = current ? "ring-2 ring-brand ring-offset-2 ring-offset-paper" : "";
  return (
    <Link href="/profile" aria-label={`Profile, @${handle}`} className={`grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold uppercase text-white ${ring}`}
      style={{ width: size, height: size, fontSize: size * 0.42, background: photo ? undefined : avatarColor(handle) }}>
      {photo
        // eslint-disable-next-line @next/next/no-img-element -- a small data URL the user uploaded
        ? <img src={photo} alt="" className="h-full w-full object-cover" />
        : handle.replace(/^member_/, "").slice(0, 1)}
    </Link>
  );
}

/** A stable colour per username for the avatar, like Coinbase's initial avatars. */
export function avatarColor(handle: string) {
  let hash = 0;
  for (const char of handle) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return `oklch(0.58 0.14 ${hash})`;
}

function Logo() {
  return <Mark size={28} />;
}

export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox={MOONCAP.viewBox} fill="currentColor" aria-hidden>
      <path fillRule="evenodd" d={MOONCAP.path} />
    </svg>
  );
}

const icon = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
function PieIcon() { return <svg {...icon}><path d="M21 12a9 9 0 1 1-9-9v9z" /><path d="M15 3.5A9 9 0 0 1 20.5 9H15z" /></svg>; }
function BarsIcon() { return <svg {...icon}><path d="M6 20V9M12 20V4M18 20v-7" /></svg>; }
function ListIcon() { return <svg {...icon}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>; }
function ChartIcon() { return <svg {...icon}><path d="M3 17l5-5 4 4 8-8" /><path d="M15 8h5v5" /></svg>; }
function PlusIcon() { return <svg {...icon}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></svg>; }
function SwapIcon() { return <svg {...icon}><path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" /></svg>; }
function StarIcon() { return <svg {...icon}><path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" /></svg>; }

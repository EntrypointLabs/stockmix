"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useStore } from "@/lib/store";

const LINKS = [
  { href: "/explore", label: "Explore" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/creator", label: "Creator studio" },
];

export function Nav() {
  const path = usePathname();
  const account = useStore((state) => state.account);
  const refresh = useStore((state) => state.refresh);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh, path]);

  if (path === "/" || path === "/account") return null;

  return (
    <header className="mx-auto flex w-full max-w-[1180px] flex-wrap items-center justify-between px-5 py-4 sm:px-8">
      <div className="flex items-center gap-4">
        <Link href={account ? "/explore" : "/"} className="flex items-center gap-2 text-[20px] font-bold tracking-[-0.03em]">
          <Mark />
          Mandate
        </Link>
        <nav aria-label="Main navigation" className="hidden items-center gap-1 text-[14px] font-medium md:flex">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={path === l.href ? "page" : undefined}
              className={`rounded-full px-3 py-1.5 transition-colors ${path === l.href ? "bg-tray text-ink" : "text-ink-2 hover:text-ink"}`}
            >
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="flex items-center gap-1 sm:gap-2">
        <Link href={account ? "/portfolio" : "/account"} className="max-w-[92px] truncate rounded-full px-3 py-2 text-[13px] font-semibold hover:bg-tray sm:max-w-40">
          {account ? `@${account.handle}` : "Log in"}
        </Link>
        <Link
          href="/create"
          className="whitespace-nowrap rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-white transition-transform active:scale-[0.97]"
        >
          Create<span className="hidden sm:inline"> index</span>
        </Link>
      </div>
      <nav aria-label="Sections" className="-mx-1 mt-3 flex w-[calc(100%+8px)] gap-0.5 overflow-x-auto text-sm md:hidden">
        {LINKS.map((item) => <Link key={item.href} href={item.href}
          aria-current={path === item.href ? "page" : undefined}
          className={`whitespace-nowrap rounded-full px-2.5 py-1.5 font-medium ${path === item.href ? "bg-tray text-ink" : "text-ink-2"}`}>{item.label}</Link>)}
      </nav>
    </header>
  );
}

export function Mark() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
      <circle cx="5.2" cy="5.2" r="4.2" fill="currentColor" />
      <circle cx="14.8" cy="5.2" r="4.2" fill="currentColor" />
      <circle cx="5.2" cy="14.8" r="4.2" fill="currentColor" />
      <circle cx="14.8" cy="14.8" r="4.2" fill="#d1373d" />
    </svg>
  );
}

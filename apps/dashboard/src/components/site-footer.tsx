"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LIGHT_ONLY } from "./mode";
import { SIDEBAR } from "./nav";

export function SiteFooter() {
  const path = usePathname();
  if (LIGHT_ONLY.has(path)) return null;
  return (
    <footer className={`${SIDEBAR} pb-20 lg:pb-4`}>
      <div className="flex gap-1 px-2 text-[13px] text-ink-3 sm:px-5">
        <Link href="/terms" className="grid min-h-11 place-items-center px-3 hover:text-ink">Terms</Link>
        <Link href="/privacy" className="grid min-h-11 place-items-center px-3 hover:text-ink">Privacy</Link>
      </div>
    </footer>
  );
}

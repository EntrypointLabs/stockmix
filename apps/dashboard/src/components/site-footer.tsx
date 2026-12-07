"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LIGHT_ONLY } from "./mode";

/** Phones only: on desktop, Terms and Privacy sit at the foot of the sidebar. */
export function SiteFooter() {
  const path = usePathname();
  if (LIGHT_ONLY.has(path)) return null;
  return (
    <footer className="px-5 pb-24 text-[13px] text-ink-3 sm:px-8 lg:hidden">
      <Link href="/terms" className="underline underline-offset-4">Terms</Link> ·{" "}
      <Link href="/privacy" className="underline underline-offset-4">Privacy</Link>
    </footer>
  );
}

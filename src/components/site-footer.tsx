"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMode } from "./mode";

export function SiteFooter() {
  const path = usePathname();
  const creator = useMode() === "creator";
  if (path === "/" || path === "/account") return null;
  return (
    <footer className={`mx-auto w-full ${creator ? "max-w-[1360px]" : "max-w-[1180px]"} px-5 pb-10 text-[13px] leading-relaxed text-ink-3 sm:px-8`}>
      <Link href="/terms" className="underline underline-offset-4">Terms</Link> ·{" "}
      <Link href="/privacy" className="underline underline-offset-4">Privacy</Link>
    </footer>
  );
}

"use client";

import { usePathname } from "next/navigation";
import { LIGHT_ONLY, useMode } from "./mode";

export function SiteMain({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const creator = useMode() === "creator";
  if (LIGHT_ONLY.has(path)) return <main className="w-full">{children}</main>;
  return <main className={`mx-auto w-full px-5 pb-16 sm:px-8 ${creator ? "max-w-[1360px]" : "max-w-[1180px]"}`}>{children}</main>;
}

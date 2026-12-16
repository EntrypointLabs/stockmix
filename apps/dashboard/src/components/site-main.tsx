"use client";

import { usePathname } from "next/navigation";
import { isLightOnly } from "./mode";
import { SIDEBAR } from "./nav";

/** Pages laid out edge to edge in panels split by hairlines, as Coinbase Advanced does. */
const FULL_BLEED = new Set(["/portfolio", "/transfer", "/orders", "/feed", "/cards", "/cards/new", "/solana"]);

export function SiteMain({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (isLightOnly(path)) return <main className="w-full">{children}</main>;
  if (FULL_BLEED.has(path)) return (
    <div className={`${SIDEBAR} overflow-x-clip`}>
      <main className="min-h-[calc(100dvh-184px)] w-full lg:min-h-[calc(100dvh-120px)]">{children}</main>
    </div>
  );
  return (
    <div className={`${SIDEBAR} overflow-x-clip`}>
      <main className="mx-auto min-h-[calc(100dvh-184px)] w-full max-w-[1920px] px-5 pb-10 pt-6 sm:px-8 lg:min-h-[calc(100dvh-120px)]">{children}</main>
    </div>
  );
}

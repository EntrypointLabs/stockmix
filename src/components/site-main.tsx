"use client";

import { usePathname } from "next/navigation";
import { LIGHT_ONLY } from "./mode";
import { SIDEBAR } from "./nav";

/** Pages laid out edge to edge in panels split by hairlines, as Coinbase Advanced does. */
const FULL_BLEED = new Set(["/portfolio", "/transfer", "/orders"]);

export function SiteMain({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (LIGHT_ONLY.has(path)) return <main className="w-full">{children}</main>;
  if (FULL_BLEED.has(path)) return (
    <div className={`${SIDEBAR} overflow-x-clip`}>
      <main className="w-full pb-16 lg:pb-0">{children}</main>
    </div>
  );
  return (
    <div className={`${SIDEBAR} overflow-x-clip`}>
      <main className="mx-auto w-full max-w-[1280px] px-5 pb-10 pt-6 sm:px-8 lg:pb-16">{children}</main>
    </div>
  );
}

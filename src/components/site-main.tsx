"use client";

import { usePathname } from "next/navigation";
import { LIGHT_ONLY, useMode } from "./mode";
import { SIDEBAR } from "./nav";

export function SiteMain({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const creator = useMode() === "creator";
  if (LIGHT_ONLY.has(path)) return <main className="w-full">{children}</main>;
  return (
    <div className={`${SIDEBAR} overflow-x-clip`}>
      <main className={`mx-auto w-full px-5 pb-10 pt-6 sm:px-8 lg:pb-16 ${creator ? "max-w-[1280px]" : "max-w-[1180px]"}`}>{children}</main>
    </div>
  );
}

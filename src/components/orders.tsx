"use client";

import Link from "next/link";
import { useStore } from "@/lib/store";
import { SignInLink } from "./auth-shell";
import { Transactions } from "./portfolio";

/** Every buy and sell, as Coinbase Advanced's Orders page lists them. */
export function Orders() {
  const { ready, account, orders } = useStore();
  if (!ready) return <p role="status" className="px-5 pt-6 text-ink-3">Loading orders…</p>;
  if (!account) return (
    <div className="max-w-md px-5 pt-6">
      <p className="text-ink-2">Sign in to see your orders.</p>
      <SignInLink next="/orders" className="mt-4 inline-flex rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white">Sign in</SignInLink>
    </div>
  );
  return (
    <section aria-labelledby="orders-title">
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h1 id="orders-title" className="text-[16px] font-semibold">All orders <span className="ml-1 font-medium text-ink-3">{orders.length}</span></h1>
        <Link href="/explore" className="rounded-full bg-tray px-4 py-1.5 text-[13px] font-semibold hover:bg-[#2b2e35]">Trade</Link>
      </div>
      <Transactions orders={orders} />
    </section>
  );
}

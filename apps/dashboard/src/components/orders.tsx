"use client";

import Link from "next/link";
import { useStore } from "@/lib/store";
import { SignInLink } from "./auth-shell";
import { Transactions } from "./portfolio";
import { TableSkeleton } from "./skeletons";
import { EmptyIcons, EmptyState, PRIMARY_PILL } from "./ui";

/** Every buy and sell, as Coinbase Advanced's Orders page lists them. */
export function Orders() {
  const { ready, account, orders } = useStore();
  if (!ready) return <TableSkeleton />;
  if (!account) return <EmptyState icon={EmptyIcons.lock} title="Sign in to see your orders" body="Every buy and sell you make is listed here."
    action={<SignInLink next="/orders" className={PRIMARY_PILL}>Sign in</SignInLink>} className="pt-20" />;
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

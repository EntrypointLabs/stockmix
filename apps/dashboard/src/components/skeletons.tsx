import { Skeleton } from "./ui";

/** Loading placeholders shaped like the screens they stand in for, so nothing jumps when data arrives. */

function Rows({ count = 4, className = "" }: { count?: number; className?: string }) {
  return (
    <div className={`grid gap-4 ${className}`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
          <Skeleton className="h-3.5 flex-1" />
          <Skeleton className="h-3.5 w-20" />
        </div>
      ))}
    </div>
  );
}

export function PortfolioSkeleton() {
  return (
    <div role="status" aria-label="Loading portfolio" className="grid min-h-[calc(100svh-60px)] grid-cols-[minmax(0,1fr)] lg:grid-cols-[280px_minmax(0,1fr)]">
      <div className="order-last hidden border-r border-line p-4 lg:order-none lg:block">
        <Skeleton className="h-11 w-full rounded-lg" />
        <Skeleton className="mt-6 h-4 w-24" />
        <Rows count={3} className="mt-5" />
        <Skeleton className="mt-8 h-24 w-full rounded-lg" />
      </div>
      <div>
        <div className="border-b border-line px-5 pb-5 pt-5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="mt-3 h-8 w-48" />
          <Skeleton className="mt-3 h-3.5 w-36" />
        </div>
        <div className="flex gap-6 border-b border-line px-5 py-3.5"><Skeleton className="h-4 w-16" /><Skeleton className="h-4 w-24" /></div>
        {[2, 3].map((n) => (
          <div key={n} className="border-b border-line px-5 py-5">
            <Skeleton className="h-5 w-40" />
            <Rows count={n} className="mt-5" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="px-5 py-5">
      <Skeleton className="h-5 w-32" />
      <Rows count={rows} className="mt-6" />
    </div>
  );
}

export function WalletSkeleton() {
  return (
    <div role="status" aria-label="Opening your wallet" className="grid gap-5">
      <div className="grid gap-2 sm:grid-cols-2"><Skeleton className="h-11 rounded-xl" /><Skeleton className="h-11 rounded-xl" /></div>
      <Skeleton className="h-[68px] rounded-2xl" />
      <div className="grid justify-items-center gap-4 rounded-2xl border border-line p-5">
        <Skeleton className="h-[184px] w-[184px] rounded-xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
      </div>
      <Skeleton className="h-[50px] rounded-full" />
      <Skeleton className="h-[44px] rounded-full" />
    </div>
  );
}

export function ProfileSkeleton() {
  return (
    <div role="status" aria-label="Loading your profile" className="grid max-w-[720px] gap-5">
      <div className="rounded-2xl border border-line p-6">
        <div className="flex items-center gap-4"><Skeleton className="h-16 w-16 rounded-full" /><div className="grid flex-1 gap-2"><Skeleton className="h-6 w-56" /><Skeleton className="h-3.5 w-40" /></div></div>
        <div className="mt-6 grid grid-cols-3 gap-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 rounded-lg" />)}</div>
      </div>
      <div className="grid gap-5 rounded-2xl border border-line p-6">
        <Skeleton className="h-5 w-24" />
        {[0, 1, 2].map((i) => <div key={i} className="grid gap-2"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-3.5 w-48" /></div>)}
      </div>
    </div>
  );
}

/** Dashboards with a figures strip and panels: Studio, the index page and the builder. */
export function DashboardSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-4 pt-2">
      <Skeleton className="h-7 w-48" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[112px] rounded-2xl" />)}</div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Skeleton className="h-[320px] rounded-2xl" />
        <div className="grid content-start gap-4"><Skeleton className="h-[140px] rounded-2xl" /><Skeleton className="h-[160px] rounded-2xl" /></div>
      </div>
    </div>
  );
}

export const BASKET_GRID = "grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";

export function BasketGridSkeleton() {
  return (
    <div className={BASKET_GRID} role="status" aria-label="Loading baskets">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="rounded-2xl border border-line bg-panel p-4">
          <Skeleton className="h-7 w-24 rounded-full" />
          <Skeleton className="mt-4 h-5 w-32" />
          <Skeleton className="mt-2 h-3 w-24" />
          <Skeleton className="mt-5 h-24 w-full" />
          <Skeleton className="mt-3 h-8 w-full rounded-xl" />
        </div>
      ))}
    </div>
  );
}

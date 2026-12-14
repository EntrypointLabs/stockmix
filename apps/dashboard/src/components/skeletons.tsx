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

export function CardsSkeleton() {
  return (
    <div role="status" aria-label="Loading your cards">
      <div className="flex gap-5 border-b border-line px-5 py-5"><Skeleton className="h-4 w-16" /><Skeleton className="h-4 w-12" /></div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-8 px-4 py-6 sm:grid-cols-[repeat(auto-fill,minmax(210px,1fr))] sm:gap-x-6 sm:px-8 sm:py-8">
        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="aspect-[5/7] w-full rounded-xl" />)}
      </div>
    </div>
  );
}

export function CardBuilderSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="grid grid-cols-[minmax(0,1fr)] lg:min-h-[calc(100svh-60px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)]">
      <div className="grid place-items-center border-line px-6 py-4 lg:border-r lg:py-10"><Skeleton className="aspect-[5/7] w-[116px] rounded-xl sm:w-[220px] lg:w-[min(360px,80%)]" /></div>
      <div className="grid content-start gap-5 px-4 pt-5 sm:px-8">
        <Skeleton className="mx-auto h-9 w-2/3 rounded-full" /><Skeleton className="h-7 w-1/2" />
        {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-12 w-full rounded-xl" />)}
      </div>
    </div>
  );
}

/** The amount, shortcuts and button of the trade panel. */
export function TicketSkeleton() {
  return (
    <div role="status" aria-label="Loading what you own">
      <Skeleton className="mt-5 h-12 w-32" />
      <div className="mt-5 flex gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 flex-1 rounded-full" />)}</div>
      <Skeleton className="mt-4 h-12 w-full rounded-full" />
    </div>
  );
}

/** The next few posts of a grid of cards, for use inside its list. */
export const PostCardsSkeleton = () => Array.from({ length: 3 }, (_, i) => (
  <li key={i} className="rounded-2xl border border-line p-4">
    <div className="flex items-center gap-2.5"><Skeleton className="h-10 w-10 rounded-full" /><Skeleton className="h-4 w-36" /></div>
    <Skeleton className="mt-3 h-4 w-4/5" />
    <Skeleton className="mt-3 h-[150px] w-full rounded-xl" />
  </li>
));

/** The feed on a desktop: posts on the left, the chosen one on the right. */
export const FEED_GRID = "lg:grid lg:grid-cols-[360px_minmax(0,1fr)] xl:grid-cols-[420px_minmax(0,1fr)]";

export function PostsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading posts" className="divide-y divide-line">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="px-4 py-5 lg:px-5 lg:py-4">
          <div className="flex items-center gap-2.5"><Skeleton className="h-10 w-10 rounded-full lg:h-8 lg:w-8" /><Skeleton className="h-4 w-36" /></div>
          <Skeleton className="mt-3 h-4 w-4/5" />
          <Skeleton className="mt-3 h-[150px] w-full rounded-xl lg:h-4 lg:w-3/5 lg:rounded-md" />
        </div>
      ))}
    </div>
  );
}

export function FeedSkeleton() {
  return (
    <div className={FEED_GRID}>
      <div className="border-line lg:min-h-[calc(100dvh-60px)] lg:border-r">
        <div className="flex gap-6 border-b border-line px-4 pb-3 pt-4"><Skeleton className="h-4 w-20" /><Skeleton className="h-4 w-20" /></div>
        <PostsSkeleton />
      </div>
      <div className="hidden p-8 lg:block">
        <div className="flex justify-between"><Skeleton className="h-8 w-56" /><Skeleton className="h-8 w-24" /></div>
        <Skeleton className="mt-8 h-[260px] w-full rounded-xl" />
        <div className="mt-8 grid grid-cols-[minmax(0,1fr)_300px] gap-8"><Skeleton className="h-40 rounded-xl" /><Skeleton className="h-40 rounded-xl" /></div>
      </div>
    </div>
  );
}

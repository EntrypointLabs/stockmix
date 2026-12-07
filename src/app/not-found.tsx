import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl pb-20 pt-16 text-center sm:pt-24">
      <p className="text-[13px] font-medium text-ink-3">404</p>
      <h1 className="mt-2 text-[34px] font-bold leading-tight tracking-[-0.03em] sm:text-[40px]">This page isn’t here.</h1>
      <p className="mt-3 text-[15px] text-ink-2">The link may be old, or the index may have been renamed.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link href="/explore" className="rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-white">Explore indexes</Link>
        <Link href="/create" className="rounded-full border border-line px-4 py-2.5 text-sm font-semibold hover:bg-tray">Create an index</Link>
      </div>
    </div>
  );
}

import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading your card" className="flex min-h-svh flex-col items-center justify-center gap-8 px-5">
      <Skeleton className="aspect-[5/7] w-[min(300px,70vw,44svh)] rounded-xl" />
      <Skeleton className="h-8 w-60" />
      <Skeleton className="h-14 w-full max-w-[340px] rounded-full" />
    </div>
  );
}

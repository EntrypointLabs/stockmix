import { BasketGridSkeleton } from "@/components/skeletons";
import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <>
      <Skeleton className="mb-5 h-5 w-56" />
      <Skeleton className="mb-5 h-9 w-44 rounded-full" />
      <Skeleton className="mb-4 h-9 w-52 rounded-full" />
      <BasketGridSkeleton />
    </>
  );
}

"use client";

import { useStore } from "@/lib/store";
import { DashboardSkeleton } from "./skeletons";

/** Waits for the session to load. Building needs no account; publishing asks for one at the last step. */
export function CreateAccess({ children }: { children: React.ReactNode }) {
  const { ready, error } = useStore();
  if (!ready) return <DashboardSkeleton label="Loading the builder" />;
  if (error) return <p role="alert" className="text-sm text-down">{error}</p>;
  return children;
}

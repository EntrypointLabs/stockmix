import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LIVE } from "@/lib/network";
import { Cards } from "@/components/cards";

export const instant = false;
export const metadata: Metadata = { title: "Cards | Stockmix" };

export default async function Page({ searchParams }: PageProps<"/cards">) {
  if (LIVE) notFound();
  const { tab } = await searchParams;
  return <Cards startTab={tab === "sent" ? "sent" : "received"} />;
}

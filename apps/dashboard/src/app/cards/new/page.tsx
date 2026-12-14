import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LIVE } from "@/lib/network";
import { CardBuilder } from "@/components/card-builder";
import { forPage, getStocks } from "@/lib/stocks";

export const instant = false;
export const metadata: Metadata = { title: "Send a card | Stockmix" };

export default async function Page({ searchParams }: PageProps<"/cards/new">) {
  if (LIVE) notFound();
  const { index } = await searchParams;
  return <CardBuilder stocks={forPage(await getStocks())} startWith={typeof index === "string" && /^[\w-]{1,120}$/.test(index) ? index : null} />;
}

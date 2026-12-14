import type { Metadata } from "next";
import { connection } from "next/server";
import { ExploreMarket } from "@/components/explore-market";
import { readDesk } from "@/lib/desk-db";
import { syncedRead } from "@/lib/desk-sync";
import { forPage, getStocks } from "@/lib/stocks";

export const instant = false;

export const metadata: Metadata = {
  title: "Explore indexes on Base | Stockmix",
  description: "Browse published and sample stock indexes on Stockmix. See prices, rules, and performance.",
};

export default async function Page() {
  await connection();
  const stocks = await getStocks();
  // Rendered for a signed-out reader, so gated baskets arrive redacted; the desk API fills in what the user may see.
  const initialIndexes = (await syncedRead(() => readDesk(null, stocks))).indexes;
  return <ExploreMarket stocks={forPage(stocks)} initialIndexes={initialIndexes} />;
}

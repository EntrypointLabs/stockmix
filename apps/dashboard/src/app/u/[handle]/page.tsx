import type { Metadata } from "next";
import { connection } from "next/server";
import { CreatorProfile } from "@/components/creator-profile";
import { readDesk } from "@/lib/desk-db";
import { syncedRead } from "@/lib/desk-sync";
import { forPage, getStocks } from "@/lib/stocks";

export const instant = false;

export async function generateMetadata({ params }: PageProps<"/u/[handle]">): Promise<Metadata> {
  const { handle } = await params;
  return { title: `@${decodeURIComponent(handle)} | Stockmix`, description: `Stock indexes published by @${decodeURIComponent(handle)} on Stockmix.` };
}

export default async function Page({ params }: PageProps<"/u/[handle]">) {
  await connection();
  const { handle } = await params;
  const stocks = await getStocks();
  // Rendered for a signed-out reader, so gated baskets arrive redacted; the desk API fills in what the user may see.
  const initialIndexes = (await syncedRead(() => readDesk(null, stocks))).indexes;
  return <CreatorProfile handle={decodeURIComponent(handle)} stocks={forPage(stocks)} initialIndexes={initialIndexes} />;
}

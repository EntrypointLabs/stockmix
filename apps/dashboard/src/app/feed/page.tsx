import type { Metadata } from "next";
import { Feed } from "@/components/feed";
import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { LIVE } from "@/lib/network";
import { privySettings } from "@/lib/privy-server";
import { forPage, getStocks } from "@/lib/stocks";

export const instant = false;
export const metadata: Metadata = { title: "Feed | Stockmix", description: "See what people are buying on Stockmix, and why." };

export default async function Page({ searchParams }: PageProps<"/feed">) {
  const { tab } = await searchParams;
  const feed = <Feed stocks={forPage(await getStocks())} startTab={tab === "all" || tab === "following" ? tab : undefined} />;
  // Copying a trade for real spends from the person's wallet, so it has to be loaded here too.
  const privy = privySettings();
  return LIVE ? <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>{feed}</EmbeddedWalletProvider> : feed;
}

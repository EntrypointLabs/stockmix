import type { Metadata } from "next";
import { connection } from "next/server";
import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { SolanaMarket } from "@/components/solana-market";
import { EmptyIcons, EmptyState, GREY_PILL } from "@/components/ui";
import { privySettings } from "@/lib/privy-server";
import { getSolanaStocks } from "@/lib/solana/stocks";

export const instant = false;

export const metadata: Metadata = {
  title: "Buy a basket of tokenized stocks on Solana | Stockmix",
  description: "Describe a basket in plain words, check each stock's price and liquidity, and buy it with USDC on Solana.",
};

export default async function Page() {
  await connection();
  const stocks = await getSolanaStocks().catch((error: unknown) => {
    console.error(`solana page: ${error instanceof Error ? error.message : error}`);
    return [];
  });
  if (!stocks.length) return (
    <EmptyState className="py-24" icon={EmptyIcons.chart} title="Prices aren’t loading"
      body="CoinGecko didn’t answer. Try again in a minute."
      action={<a href="/solana" className={GREY_PILL}>Try again</a>} />
  );
  const privy = privySettings();
  return (
    <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>
      <SolanaMarket stocks={stocks} />
    </EmbeddedWalletProvider>
  );
}

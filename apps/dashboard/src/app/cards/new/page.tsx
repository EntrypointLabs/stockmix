import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LIVE } from "@/lib/network";
import { CardBuilder } from "@/components/card-builder";
import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { privySettings } from "@/lib/privy-server";
import { forPage, getStocks } from "@/lib/stocks";

export const instant = false;
export const metadata: Metadata = { title: "Send a card | Stockmix" };

export default async function Page({ searchParams }: PageProps<"/cards/new">) {
  if (LIVE) notFound();
  const { index } = await searchParams;
  const privy = privySettings();
  return (
    <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>
      <CardBuilder stocks={forPage(await getStocks())} startWith={typeof index === "string" && /^[\w-]{1,120}$/.test(index) ? index : null} />
    </EmbeddedWalletProvider>
  );
}

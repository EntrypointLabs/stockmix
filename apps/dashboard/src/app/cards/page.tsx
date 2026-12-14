import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LIVE } from "@/lib/network";
import { Cards } from "@/components/cards";
import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { privySettings } from "@/lib/privy-server";

export const instant = false;
export const metadata: Metadata = { title: "Cards | Stockmix" };

export default async function Page({ searchParams }: PageProps<"/cards">) {
  if (LIVE) notFound();
  const { tab } = await searchParams;
  const privy = privySettings();
  return (
    <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>
      <Cards startTab={tab === "sent" ? "sent" : "received"} />
    </EmbeddedWalletProvider>
  );
}

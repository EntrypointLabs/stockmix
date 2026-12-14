import type { Metadata } from "next";
import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { Profile } from "@/components/profile";
import { privySettings } from "@/lib/privy-server";
import { forPage, getStocks } from "@/lib/stocks";

export const metadata: Metadata = { title: "Profile | Stockmix" };

export default async function Page() {
  const privy = privySettings();
  return (
    <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>
      <Profile stocks={forPage(await getStocks())} />
    </EmbeddedWalletProvider>
  );
}

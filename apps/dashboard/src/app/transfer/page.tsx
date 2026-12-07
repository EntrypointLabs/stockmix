import type { Metadata } from "next";
import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { Transfer } from "@/components/transfer";
import { privySettings } from "@/lib/privy-server";

export const metadata: Metadata = { title: "Transfer | Stockmix" };

export default function Page() {
  const privy = privySettings();
  return (
    <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>
      <Transfer />
    </EmbeddedWalletProvider>
  );
}

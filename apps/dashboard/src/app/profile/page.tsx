import type { Metadata } from "next";
import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { Profile } from "@/components/profile";
import { privySettings } from "@/lib/privy-server";

export const metadata: Metadata = { title: "Profile | Mandate" };

export default function Page() {
  const privy = privySettings();
  return (
    <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>
      <Profile />
    </EmbeddedWalletProvider>
  );
}

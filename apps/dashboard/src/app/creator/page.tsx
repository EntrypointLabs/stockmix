import { CreatorStudio } from "@/components/creator-studio";
import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { privySettings } from "@/lib/privy-server";
import { getStocks } from "@/lib/stocks";

export default async function Page() {
  const privy = privySettings();
  return (
    <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>
      <CreatorStudio stocks={await getStocks()} />
    </EmbeddedWalletProvider>
  );
}

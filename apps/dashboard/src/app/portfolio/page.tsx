import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { Portfolio } from "@/components/portfolio";
import { privySettings } from "@/lib/privy-server";
import { getStocks } from "@/lib/stocks";

export default async function Page() {
  const privy = privySettings();
  return (
    <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>
      <Portfolio stocks={await getStocks()} />
    </EmbeddedWalletProvider>
  );
}

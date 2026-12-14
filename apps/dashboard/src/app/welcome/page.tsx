import type { Metadata } from "next";
import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { Welcome } from "@/components/welcome";
import { safeNext } from "@/lib/next-path";
import { privySettings } from "@/lib/privy-server";

export const metadata: Metadata = { title: "Set up your account | Stockmix" };

export default async function Page({ searchParams }: PageProps<"/welcome">) {
  const query = await searchParams;
  const privy = privySettings();
  return (
    <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>
      <Welcome next={safeNext(query.next)} />
    </EmbeddedWalletProvider>
  );
}

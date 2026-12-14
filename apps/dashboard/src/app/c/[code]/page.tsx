import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LIVE } from "@/lib/network";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { SESSION_COOKIE } from "@mandate/config";
import Link from "next/link";
import { CardOpening } from "@/components/card-opening";
import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { money } from "@/components/gift-card";
import { EmptyIcons, EmptyState, PRIMARY_PILL } from "@/components/ui";
import { cardCode } from "@/lib/cards";
import { readIdentity, syncChainCard } from "@/lib/card-reader";
import { readCard } from "@/lib/cards-db";
import { PRIVY_IDENTITY_COOKIE, privySettings } from "@/lib/privy-server";
import { DeskError, getAccount } from "@/lib/desk-db";
import { syncedRead } from "@/lib/desk-sync";
import { getStocks } from "@/lib/stocks";

export const instant = false;

async function load(code: string, session?: string, identityToken?: string) {
  await connection();
  if (!cardCode.safeParse(code).success) return null;
  const stocks = await getStocks();
  try {
    // If Base can't be reached the card still opens, as it was last seen.
    await syncChainCard(code).catch((error) => { if (error instanceof DeskError) throw error; });
    const reader = await syncedRead(() => getAccount(session));
    const identity = await readIdentity(reader, identityToken);
    return await syncedRead(() => readCard(code, reader, stocks, identity));
  } catch (error) {
    if (error instanceof DeskError) return null;
    throw error;
  }
}

/** The preview names the sender and the amount but not the message, which is for the person who opens it. */
export async function generateMetadata({ params }: PageProps<"/c/[code]">): Promise<Metadata> {
  const card = await load((await params).code);
  const robots = { index: false, follow: false };
  // The link is the key to the money, so it must not travel in a Referer header.
  const referrer = "no-referrer" as const;
  if (!card) return { title: "Card | Stockmix", robots, referrer };
  const title = `@${card.sender} sent you ${money(card.cents)} on Stockmix`;
  const description = "Open your card to see what’s inside.";
  return { title, description, robots, referrer, openGraph: { title, description, type: "website" }, twitter: { card: "summary_large_image", title, description } };
}

export default async function Page({ params, searchParams }: PageProps<"/c/[code]">) {
  if (LIVE) notFound();
  const [{ code }, { opened }, jar] = await Promise.all([params, searchParams, cookies()]);
  const card = await load(code, jar.get(SESSION_COOKIE)?.value, jar.get(PRIVY_IDENTITY_COOKIE)?.value);
  if (!card) return <EmptyState icon={EmptyIcons.gift} title="This card doesn’t exist" body="Check the link with whoever sent it."
    action={<Link href="/explore" className={PRIMARY_PILL}>Browse indexes</Link>} className="min-h-svh justify-center" />;
  const privy = privySettings();
  return (
    <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>
      <CardOpening initial={card} startOpen={opened === "1"} />
    </EmbeddedWalletProvider>
  );
}

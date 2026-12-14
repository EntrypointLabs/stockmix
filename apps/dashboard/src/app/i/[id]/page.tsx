import { createHash } from "node:crypto";
import type { Metadata } from "next";
import { connection } from "next/server";
import { EmbeddedWalletProvider } from "@/components/embedded-wallet";
import { IndexView } from "@/components/index-view";
import { readPublicIndex } from "@/lib/desk-db";
import { syncedRead } from "@/lib/desk-sync";
import { feeLabel } from "@/lib/fees";
import { exactPct } from "@/lib/format";
import { publicDescription } from "@/lib/gate";
import { privySettings } from "@/lib/privy-server";
import { maxSnapshotLength, restoreSnapshot } from "@/lib/shared-index";
import { forPage, getStocks } from "@/lib/stocks";

export const instant = false;

function readSnapshot(encoded: unknown) {
  if (typeof encoded !== "string" || encoded.length > maxSnapshotLength || !/^[\w-]+$/.test(encoded)) return null;
  try {
    const json = Buffer.from(encoded, "base64url").toString("utf8");
    const digest = createHash("sha256").update(json).digest("hex").slice(0, 24);
    return restoreSnapshot(JSON.parse(json), `snapshot-${digest}`);
  } catch {
    return null;
  }
}

/**
 * Link previews are built from the signed-out view of the index, so a shared link never puts gated holdings
 * in a chat or social card. The page body itself carries no index data: the client loads it from the desk API,
 * which redacts it for the reader.
 */
export async function generateMetadata({ params, searchParams }: PageProps<"/i/[id]">): Promise<Metadata> {
  const [{ id }, { snapshot }] = await Promise.all([params, searchParams]);
  if (snapshot !== undefined) return { title: "Shared index snapshot | Stockmix" };
  // The read stamps the current time, so it runs per request rather than at prerender.
  await connection();
  const stocks = await getStocks();
  const index = await syncedRead(() => readPublicIndex(id, stocks)).catch(() => null);
  if (!index) return { title: "Index | Stockmix" };
  const title = `${index.name} by @${index.creator} | Stockmix`;
  const m = index.mandate;
  const description = `${publicDescription(index)} Creator fee: ${feeLabel(m.feeBps).toLowerCase()}. ` +
    `Cap ${exactPct(m.maxWeight)} per company.${index.locked ? " Buy to see the full basket." : ""}`;
  return { title, description, openGraph: { title, description, type: "website" }, twitter: { card: "summary_large_image", title, description } };
}

export default async function Page({ params, searchParams }: PageProps<"/i/[id]">) {
  const [{ id }, { snapshot }] = await Promise.all([params, searchParams]);
  const shared = snapshot === undefined ? null : readSnapshot(snapshot);
  if (snapshot !== undefined && !shared) {
    return <h1 className="pt-16 text-xl font-semibold">This index snapshot link is invalid.</h1>;
  }
  const privy = privySettings();
  return (
    <EmbeddedWalletProvider appId={privy.configured ? privy.appId : ""}>
      <IndexView key={shared?.id ?? id} id={shared?.id ?? id} shared={shared} stocks={forPage(await getStocks())} />
    </EmbeddedWalletProvider>
  );
}

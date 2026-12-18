import { indexPublishers, readPublicIndex } from "./desk-db";
import { syncedRead } from "./desk-sync";
import type { Stock } from "./universe";
import { SAMPLE_PUBLISHER } from "./vault-access";

/**
 * An index as a signed-out visitor sees it, with the wallets whose vault for it counts: those linked to its owner,
 * or Stockmix's deployer for sample indexes. Null when there is no such index.
 */
export function findPublicIndex(id: string, stocks: Stock[]) {
  return syncedRead(() => {
    const index = readPublicIndex(id, stocks);
    if (!index) return null;
    const publishers = indexPublishers(id);
    const wallets: string[] = publishers?.sample ? (SAMPLE_PUBLISHER ? [SAMPLE_PUBLISHER] : []) : publishers?.wallets ?? [];
    return { index, publishers: wallets };
  });
}

import { readChainCard } from "./card-chain";
import { markChecked, saveChainCard, storedCard, unconfirmedCards, type Identity } from "./cards-db";
import { privyAccountId, type UserRow } from "./desk-db";
import { syncedRead, syncedWrite } from "./desk-sync";
import { privySettings, verifyPrivyIdentity } from "./privy-server";

/**
 * Which emails and wallets `user` has proved are theirs. A password account's email was never verified, so it counts
 * only where Privy isn't set up, which is local development.
 */
export async function readIdentity(user: UserRow | null, token?: string): Promise<Identity> {
  const nobody = { emails: [], wallets: [] };
  if (!user) return nobody;
  const settings = privySettings();
  if (user.password !== "privy") return settings.requested ? nobody : { ...nobody, emails: [user.email.toLowerCase()] };
  const found = token ? await verifyPrivyIdentity(token, settings).catch(() => null) : null;
  return found && privyAccountId(settings.appId, found.subject) === user.id ? found : nobody;
}

/** Brings a card held by the MandateCards contract up to date. Cards held in the ledger need nothing. */
export async function syncChainCard(code: string) {
  const row = await syncedRead(() => storedCard(code));
  if (!row.link || (row.chain_state !== "pending" && row.chain_state !== "ready")) return;
  const card = await readChainCard(row);
  if (card && card.state !== row.chain_state) await syncedWrite(() => saveChainCard(code, card));
}

const CHECKS = 5;

/** Looks a few unconfirmed payments up in the contract. With more waiting, each call takes the next few, so none is left out. */
export async function checkUnconfirmedCards(user: UserRow) {
  const codes = await syncedRead(() => unconfirmedCards(user));
  const batch = codes.slice(0, CHECKS);
  if (codes.length > CHECKS) await syncedWrite(() => markChecked(batch));
  for (const code of batch) await syncChainCard(code).catch((error) => console.error("Card check failed", error));
}

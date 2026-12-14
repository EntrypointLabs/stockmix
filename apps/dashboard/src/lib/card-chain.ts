import { createPublicClient, createWalletClient, http, isAddressEqual, keccak256, toHex, zeroAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { mandateCardsAbi, mandateFactoryAbi } from "@mandate/contracts/abi";
import deployment from "@mandate/contracts/deployments/84532.json";
import { storedCard, type ChainCard } from "./cards-db";
import { DeskError } from "./desk-db";

/*
 * Cards whose index shares are held by the MandateCards contract. The server reads the contract instead of trusting
 * the browser, and submits claims so nobody needs gas to open a gift. It can't claim a card on its own: that takes a
 * signature from the key inside the card's link, which is never sent here.
 */

type Deployment = { factory: Address | null; cards?: Address | null; publisher?: Address | null };
const config = deployment as unknown as Deployment;
const transport = () => http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || undefined, { timeout: 8_000 });
const reader = () => createPublicClient({ chain: baseSepolia, transport: transport() });

const CENT = BigInt(10_000);
const STATES = [null, "ready", "claimed", "taken-back"] as const;

/** Reads the card from the contract, or null while it isn't there. Throws if it isn't the card this row describes. */
export async function readChainCard(row: ReturnType<typeof storedCard>): Promise<ChainCard | null> {
  if (!config.cards || !config.factory) return null;
  const client = reader();
  const [indexId] = JSON.parse(String(row.index_ids)) as string[];
  const [[card], vault] = await Promise.all([
    client.readContract({ address: config.cards, abi: mandateCardsAbi, functionName: "cardOf", args: [row.link as Address] }),
    client.readContract({ address: config.factory, abi: mandateFactoryAbi, functionName: "vaultOf", args: [keccak256(toHex(indexId))] }),
  ]);
  const state = STATES[card.status];
  if (!state) return null;
  const guard = row.only_email ? config.publisher : zeroAddress;
  if (!isAddressEqual(card.vault, vault) || !guard || !isAddressEqual(card.guard, guard) ||
    !isAddressEqual(card.onlyFor, (row.only_wallet as Address | null) ?? zeroAddress)) {
    throw new DeskError("This card’s payment doesn’t match what it says.", 409);
  }
  return { state, cents: Number(card.paid / CENT), recipient: card.recipient };
}

/** Submits a claim the link key has signed, adding Stockmix's signature when the card was sent to an email address. */
export async function relayClaim(row: ReturnType<typeof storedCard>, recipient: Address, signature: Hex) {
  const unavailable = new DeskError("Claiming isn’t available right now. Your card is safe, so try again soon.", 503);
  const key = process.env.MANDATE_PUBLISHER_KEY;
  if (!config.cards || !key || !/^0x[0-9a-fA-F]{64}$/.test(key)) throw unavailable;
  const account = privateKeyToAccount(key as Hex);
  const client = reader();
  const link = row.link as Address;
  const guardSignature = row.only_email ? await account.signTypedData({
    domain: { name: "MandateCards", version: "1", chainId: baseSepolia.id, verifyingContract: config.cards },
    types: { Claim: [{ name: "link", type: "address" }, { name: "recipient", type: "address" }] },
    primaryType: "Claim", message: { link, recipient },
  }) : "0x";
  try {
    const { request } = await client.simulateContract({
      account, address: config.cards, abi: mandateCardsAbi, functionName: "claim", args: [link, recipient, signature, guardSignature],
    });
    const hash = await createWalletClient({ account, chain: baseSepolia, transport: transport() }).writeContract(request);
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`Claim reverted: ${hash}`);
  } catch (error) {
    const text = String(error);
    if (text.includes("InvalidClaim")) throw new DeskError("This link is incomplete. Ask the sender for the full link.", 403);
    if (text.includes("NotReady")) throw new DeskError("This card has already been claimed or taken back.", 410);
    console.error("Card claim failed", error);
    throw unavailable;
  }
}

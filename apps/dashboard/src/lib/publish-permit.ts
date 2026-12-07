import type { Address, Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import deployment from "@mandate/contracts/deployments/84532.json";

/*
 * Permits for MandateFactory.create. The factory only deploys a vault for an index ID when Stockmix's publisher
 * key has signed (indexId, the publishing wallet, a deadline), so nobody can squat a gated index's ID. The server
 * signs only for the index's owner and only for a wallet linked to their account.
 */

type Deployment = { factory: Address | null; publisher?: Address | null };
const config = deployment as unknown as Deployment;

/** True once the deployed factory checks permits (deployments written after the permit change carry `publisher`). */
export const factoryNeedsPermit = Boolean(config.factory && config.publisher);

export const PERMIT_SECONDS = 15 * 60;

export function publishTypedData(input: { factory: Address; chainId: number; indexId: string; creator: Address; deadline: bigint }) {
  return {
    domain: { name: "MandateFactory", version: "1", chainId: input.chainId, verifyingContract: input.factory },
    types: { Publish: [{ name: "indexId", type: "string" }, { name: "creator", type: "address" }, { name: "deadline", type: "uint256" }] },
    primaryType: "Publish" as const,
    message: { indexId: input.indexId, creator: input.creator, deadline: input.deadline },
  };
}

/** The publisher's account, from MANDATE_PUBLISHER_KEY. Null when it isn't set or doesn't match the deployment. */
function publisherAccount(key = process.env.MANDATE_PUBLISHER_KEY, expected = config.publisher) {
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) return null;
  const account = privateKeyToAccount(key as Hex);
  if (expected && account.address.toLowerCase() !== expected.toLowerCase()) return null;
  return account;
}

/** `expected` is the publisher the factory trusts; a key for any other address signs nothing. */
export async function signPublishPermit(indexId: string, creator: Address, now = Date.now(), key?: string, expected?: Address | null) {
  const account = publisherAccount(key, expected === undefined ? config.publisher : expected);
  if (!account || !config.factory) return null;
  const deadline = BigInt(Math.floor(now / 1000) + PERMIT_SECONDS);
  const signature = await account.signTypedData(publishTypedData({
    factory: config.factory, chainId: baseSepolia.id, indexId, creator, deadline,
  }));
  return { deadline: deadline.toString(), signature };
}

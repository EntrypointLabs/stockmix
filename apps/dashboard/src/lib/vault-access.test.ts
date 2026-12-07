import { beforeAll, describe, expect, it, vi } from "vitest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

vi.hoisted(() => { process.env.MANDATE_DEMO_DB = ":memory:"; });

import {
  getAccount, linkedWallets, linkWallet, publication, publishIndex, readDesk, saveWalletChallenge, signIn, unlinkWallet,
  walletChallengeFor, grantVaultAccess, indexPublishers,
} from "./desk-db";
import type { Index } from "./index-model";
import snapshot from "./stocks.snapshot.json";
import type { Stock } from "./universe";
import { checkVaultShares, verifyWalletSignature, WALLET_CHALLENGE_MS, walletChallenge, type ChainReader } from "./vault-access";

const stocks = snapshot as Stock[];

function account(handle: string) {
  return getAccount(signIn({ email: `${handle}@example.com`, password: "password123", handle }))!;
}

const offline: ChainReader = {
  readContract: async () => { throw new Error("no chain in tests"); },
  verifyMessage: async () => false,
};

let creator: ReturnType<typeof account>;
let gated: Index;

beforeAll(() => {
  creator = account("vaultmaker");
  gated = publishIndex(creator, publication.parse({
    name: "Vault Robots", prompt: "Robotics", themes: ["robotics"],
    basket: { cash: 0.05, flags: [], holdings: ["NVDA", "TSLA", "AMZN", "GOOGL", "INTC"].map((symbol) => ({ symbol, weight: 0.19, why: "", shapedBy: "" })) },
    mandate: { maxWeight: 0.25, cashFloor: 0.05, autoTrim: true, maxAutoTrade: 0.1, feeBps: 50 },
  }), stocks);
});

const find = (indexes: Index[], id: string) => indexes.find((index) => index.id === id)!;

describe("wallet signatures", () => {
  it("accepts the wallet's own signature over the challenge and rejects anyone else's", async () => {
    const wallet = privateKeyToAccount(generatePrivateKey());
    const other = privateKeyToAccount(generatePrivateKey());
    const message = walletChallenge({ address: wallet.address, handle: "bob", domain: "mandate.test", uri: "https://mandate.test", now: Date.now() });
    expect(message).toContain("mandate.test wants you to sign in");
    expect(message).toContain("@bob");
    expect(await verifyWalletSignature(wallet.address, message, await wallet.signMessage({ message }), offline)).toBe(true);
    expect(await verifyWalletSignature(wallet.address, message, await other.signMessage({ message }), offline)).toBe(false);
    expect(await verifyWalletSignature(wallet.address, `${message}!`, await wallet.signMessage({ message }), offline)).toBe(false);
  });

  it("falls back to the chain for smart-wallet signatures", async () => {
    const smart = { ...offline, verifyMessage: async () => true };
    expect(await verifyWalletSignature("0x000000000000000000000000000000000000dEaD", "hi", "0x1234", smart)).toBe(true);
  });
});

describe("vault share checks", () => {
  const vault = "0x00000000000000000000000000000000000000aa";
  const holder = "0x00000000000000000000000000000000000000b1";
  const owner = "0x00000000000000000000000000000000000000c1";
  const squatter = "0x00000000000000000000000000000000000000e1";
  function chain(balances: Record<string, bigint>, options: { vault?: string; creator?: string } = {}): ChainReader {
    return {
      verifyMessage: async () => false,
      readContract: async ({ functionName, args }) => {
        if (functionName === "vaultOf") return options.vault ?? vault;
        if (functionName === "creator") return options.creator ?? owner;
        return balances[String(args?.[0]).toLowerCase()] ?? BigInt(0);
      },
    };
  }

  it("counts shares only in a vault the index's owner published", async () => {
    expect(await checkVaultShares("robots", [holder], [owner], chain({ [holder]: BigInt(5) }))).toBe("held");
    expect(await checkVaultShares("robots", [holder], [owner], chain({}))).toBe("no-shares");
    expect(await checkVaultShares("robots", [], [owner], chain({ [holder]: BigInt(5) }))).toBe("no-shares");
    expect(await checkVaultShares("robots", [holder], [owner], chain({ [holder]: BigInt(5) }, { vault: `0x${"0".repeat(40)}` }))).toBe("no-vault");
  });

  it("ignores a vault someone else deployed under the index's ID", async () => {
    const squatted = chain({ [holder]: BigInt(5) }, { creator: squatter });
    expect(await checkVaultShares("robots", [holder], [owner], squatted)).toBe("unverified");
    expect(await checkVaultShares("robots", [holder], [], squatted)).toBe("unverified");
  });

  it("trusts only wallets linked to the index's owner as publishers", () => {
    expect(indexPublishers("no-such-index")).toBeNull();
    expect(indexPublishers("robots-at-work")).toEqual({ sample: true, owned: false, wallets: [] });
    expect(indexPublishers(gated.id)).toEqual({ sample: false, owned: false, wallets: [] });
    expect(indexPublishers(gated.id, creator.id)?.owned).toBe(true);
    const wallet = "0x00000000000000000000000000000000000000f5";
    saveWalletChallenge(creator, wallet, "pub", Date.now() + WALLET_CHALLENGE_MS);
    linkWallet(creator, wallet, "pub", []);
    expect(indexPublishers(gated.id)).toEqual({ sample: false, owned: false, wallets: [wallet] });
  });
});

describe("linking a wallet", () => {
  const address = "0xAbCdEf0000000000000000000000000000000001";

  it("unlocks the basket once the signed challenge is used, and only once", () => {
    const reader = account("vaultbuyer");
    const now = Date.now();
    expect(find(readDesk(reader, stocks, now).indexes, gated.id).locked).toBeDefined();
    saveWalletChallenge(reader, address, "challenge-1", now + WALLET_CHALLENGE_MS);
    expect(walletChallengeFor(reader, address, now)).toBe("challenge-1");
    linkWallet(reader, address, "challenge-1", [gated.id, "no-such-index"], now);
    expect(linkedWallets(reader)).toEqual([address.toLowerCase()]);
    expect(readDesk(reader, stocks, now).wallets).toEqual([address.toLowerCase()]);
    expect(find(readDesk(reader, stocks, now).indexes, gated.id).positions).toHaveLength(5);
    expect(() => linkWallet(reader, address, "challenge-1", [], now)).toThrow(/expired/);
  });

  it("refuses expired challenges, other accounts' challenges, and wallets linked elsewhere", () => {
    const first = account("firstowner");
    const second = account("secondowner");
    const wallet = "0x00000000000000000000000000000000000000c3";
    const now = Date.now();
    saveWalletChallenge(first, wallet, "old", now - 1);
    expect(walletChallengeFor(first, wallet, now)).toBeNull();
    expect(() => linkWallet(first, wallet, "old", [], now)).toThrow(/expired/);
    saveWalletChallenge(first, wallet, "fresh", now + WALLET_CHALLENGE_MS);
    expect(() => linkWallet(second, wallet, "fresh", [], now)).toThrow(/expired/);
    linkWallet(first, wallet, "fresh", [], now);
    saveWalletChallenge(second, wallet, "mine", now + WALLET_CHALLENGE_MS);
    expect(() => linkWallet(second, wallet, "mine", [gated.id], now)).toThrow(/another Stockmix account/);
    expect(find(readDesk(second, stocks, now).indexes, gated.id).locked).toBeDefined();
  });

  it("keeps access after unlinking, and refuses to unlink a wallet the account doesn't have", () => {
    const reader = account("unlinker");
    const wallet = "0x00000000000000000000000000000000000000d4";
    saveWalletChallenge(reader, wallet, "c", Date.now() + WALLET_CHALLENGE_MS);
    linkWallet(reader, wallet, "c", [], Date.now());
    grantVaultAccess(reader, [gated.id]);
    unlinkWallet(reader, wallet);
    expect(linkedWallets(reader)).toEqual([]);
    expect(find(readDesk(reader, stocks).indexes, gated.id).locked).toBeUndefined();
    expect(() => unlinkWallet(reader, wallet)).toThrow(/isn’t linked/);
    expect(readDesk(null, stocks).wallets).toEqual([]);
  });
});


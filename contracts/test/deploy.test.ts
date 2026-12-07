import { describe, expect, it } from "vitest";
import { keccak256, toHex, type Address } from "viem";
import sample from "../deploy/robots-at-work.json";
import universe from "../deploy/universe.json";
import { deployAll } from "../scripts/deploy-core.mjs";
import { seedIndexes } from "../../apps/dashboard/src/lib/seeds";
import snapshot from "../../apps/dashboard/src/lib/stocks.snapshot.json";
import { PROFILES } from "../../apps/dashboard/src/lib/universe";
import { Chain, account, deployAdapter, permitFor, publisherAccount } from "./evm";

describe("testnet deployment", () => {
  it("matches the app's sample index", () => {
    const [seed] = seedIndexes();
    expect(sample.id).toBe(seed.id);
    expect(sample.holdings.map((h) => [h.symbol, h.targetBps])).toEqual(seed.positions.map((p) => [p.symbol, Math.round(p.target * 10_000)]));
    expect(sample.rules.maxWeightBps).toBe(Math.round(seed.mandate.maxWeight * 10_000));
    expect(sample.rules.cashFloorBps).toBe(Math.round(seed.mandate.cashFloor * 10_000));
    expect(sample.rules.maxAutoTradeBps).toBe(Math.round(seed.mandate.maxAutoTrade * 10_000));
    expect(sample.rules.toleranceBps).toBe(Math.round(seed.mandate.tolerance * 10_000));
    expect(sample.rules.feeBps).toBe(seed.mandate.feeBps);
    expect(sample.rules.autoTrim).toBe(seed.mandate.autoTrim);
  });

  it("deploys a mock token for every priced stock an index can hold", () => {
    const priced = new Set((snapshot as { symbol: string; price: number | null }[]).filter((s) => s.price != null).map((s) => s.symbol));
    expect(universe.map((u) => u.symbol)).toEqual(Object.keys(PROFILES).filter((s) => priced.has(s)).sort());
    sample.holdings.forEach((h) => expect(universe.map((u) => u.symbol)).toContain(h.symbol));
  });

  it("deploys a working vault that a user can buy into and redeem", async () => {
    const chain = await Chain.create();
    const adapter = deployAdapter(chain);
    const out = await deployAll(adapter, sample, universe, publisherAccount.address) as { usdc: Address; factory: Address };
    const factory = chain.at("MandateFactory", out.factory);
    const vault = chain.at("MandateVault", await factory.read("vaultOf", [keccak256(toHex(sample.id))]));
    const usdc = chain.at("MockUSDC", out.usdc);
    const user = "0x00000000000000000000000000000000000000aa" as Address;
    await usdc.send("faucet", [1_000_000_000n], user);
    await usdc.send("approve", [vault.address, 1_000_000_000n], user);
    await vault.send("deposit", [1_000_000_000n, 0n], user);
    const shares = await vault.read("balanceOf", [user]) as bigint;
    expect(shares).toBeGreaterThan(9n * 10n ** 18n);
    await vault.send("redeem", [shares], user);
    expect(await vault.read("balanceOf", [user])).toBe(0n);
  });
});

describe("publishing app indexes on-chain", () => {
  it("turns every sample index's rules into a vault the constructor accepts", async () => {
    const { vaultRules } = await import("../../apps/dashboard/src/lib/chain");
    const chain = await Chain.create();
    const adapter = deployAdapter(chain);
    const out = await deployAll(adapter, sample, universe, publisherAccount.address) as unknown as { factory: Address; stocks: Record<string, Address> };
    const factory = chain.at("MandateFactory", out.factory);
    let published = 0;
    for (const index of seedIndexes()) {
      if (index.positions.some((p) => !out.stocks[p.symbol])) continue;
      const { tokens, targetBps, rules } = vaultRules(index, out.stocks);
      const id = `app-${index.id}`;
      await factory.send("create", [id, index.name, "MDX", tokens, targetBps, rules, await permitFor(factory, id, account("deployer"))]);
      published++;
    }
    expect(published).toBeGreaterThan(1);
  });

  it("passes the app's per-purchase fee (up to 5%) to the vault unchanged", async () => {
    const { vaultRules, VAULT_MAX_FEE_BPS } = await import("../../apps/dashboard/src/lib/chain");
    const [seed] = seedIndexes();
    const stocks = Object.fromEntries(seed.positions.map((p, i) => [p.symbol, `0x${String(i + 1).padStart(40, "0")}` as Address]));
    expect(VAULT_MAX_FEE_BPS).toBe(500);
    expect(vaultRules({ ...seed, mandate: { ...seed.mandate, feeBps: 500 } }, stocks).rules.feeBps).toBe(500);
    expect(vaultRules({ ...seed, mandate: { ...seed.mandate, feeBps: 37 } }, stocks).rules.feeBps).toBe(37);
  });
});

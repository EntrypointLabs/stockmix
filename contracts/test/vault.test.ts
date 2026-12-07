import { beforeEach, describe, expect, it } from "vitest";
import { parseUnits, type Address } from "viem";
import { Chain, Reverted, account, artifact, permitFor, publisherAccount, type Contract } from "./evm";

const deployer = account("deployer");
const creator = account("creator");
const alice = account("alice");
const bob = account("bob");
const keeper = account("keeper");

const usd = (n: number) => parseUnits(String(n), 6);
const e18 = (n: number) => parseUnits(String(n), 18);
const BPS = 10_000n;
const YEAR = 365 * 24 * 60 * 60;

const BASKET = [
  { symbol: "NVDA", price: 180, bps: 2500 },
  { symbol: "TSLA", price: 400, bps: 2500 },
  { symbol: "AMZN", price: 220, bps: 1800 },
  { symbol: "GOOGL", price: 250, bps: 1800 },
  { symbol: "INTC", price: 30, bps: 900 },
];

type Rules = { maxWeightBps: number; toleranceBps: number; cashFloorBps: number; maxAutoTradeBps: number; feeBps: number; autoTrim: boolean };
const RULES: Rules = { maxWeightBps: 2500, toleranceBps: 100, cashFloorBps: 500, maxAutoTradeBps: 1000, feeBps: 50, autoTrim: true };

let chain: Chain;
let usdc: Contract, oracle: Contract, swap: Contract, factory: Contract, vault: Contract;
let stocks: Contract[];

async function expectRevert(promise: Promise<unknown>, reason: string) {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error, `expected revert ${reason}`).toBeInstanceOf(Reverted);
  expect((error as Reverted).reason).toBe(reason);
}

async function setPrice(i: number, factor: number) {
  await oracle.send("setPrice", [stocks[i].address, e18(BASKET[i].price * factor)]);
}

async function createVault(id: string, rules: Rules = RULES, basket = BASKET, from = creator) {
  await factory.send("create", [id, `Mandate ${id}`, "MDX", basket.map((_, i) => stocks[i].address), basket.map((b) => b.bps), rules, await permitFor(factory, id, from)], from);
  return chain.at("MandateVault", await factory.read("vaultOf", [await keyOf(id)]) as Address);
}

async function keyOf(id: string) {
  const { keccak256, toHex } = await import("viem");
  return keccak256(toHex(id));
}

async function fund(who: Address, amount: number) {
  await usdc.send("faucet", [usd(amount)], who);
  await usdc.send("approve", [vault.address, usd(amount)], who);
}

async function deposit(who: Address, amount: number, minShares = 0n) {
  await fund(who, amount);
  return vault.send("deposit", [usd(amount), minShares], who) as Promise<bigint>;
}

const balance = (token: Contract, who: Address) => token.read("balanceOf", [who]) as Promise<bigint>;
const navOf = async () => ((await vault.read("nav")) as [bigint, bigint[]])[0];
const weights = async () => ((await vault.read("weightsBps")) as [bigint[], bigint])[0];

beforeEach(async () => {
  chain = await Chain.create();
  usdc = await chain.deploy("MockUSDC");
  oracle = await chain.deploy("MockOracle");
  swap = await chain.deploy("MockSwap", [usdc.address, oracle.address]);
  await usdc.send("setMinter", [swap.address, true]);
  stocks = [];
  for (const { symbol, price } of BASKET) {
    const token = await chain.deploy("MockToken", [`${symbol} test stock`, `${symbol}t`, 18]);
    await token.send("setMinter", [swap.address, true]);
    await oracle.send("setPrice", [token.address, e18(price)]);
    stocks.push(token);
  }
  factory = await chain.deploy("MandateFactory", [usdc.address, oracle.address, swap.address, publisherAccount.address]);
  vault = await createVault("robots-at-work");
});

describe("deposit", () => {
  it("buys the basket at target weights and mints at the $100 launch price", async () => {
    const shares = await deposit(alice, 1000);
    // Token amounts round down, so a deposit is worth a few wei less than paid. That dust stays with holders.
    const minted = shares + await balance(vault, creator); // the creator's 0.5% comes out of the shares minted
    expect(minted).toBeLessThanOrEqual(e18(10));
    expect(e18(10) - minted).toBeLessThan(1000n);
    expect(await balance(vault, alice)).toBe(shares);
    expect(e18(1000) - (await navOf())).toBeLessThan(100_000n);
    const w = await weights();
    BASKET.forEach((b, i) => expect(Number(w[i])).toBeCloseTo(b.bps, -1));
    expect(await balance(usdc, vault.address)).toBe(usd(50)); // the 5% cash target
    expect(Number(await vault.read("sharePrice"))).toBeCloseTo(100e18, -6);
  });

  it("prices later deposits at NAV so existing holders are not diluted", async () => {
    await deposit(alice, 1000);
    await setPrice(0, 1.1);
    const priceBefore = await vault.read("sharePrice") as bigint;
    await deposit(bob, 500);
    const priceAfter = await vault.read("sharePrice") as bigint;
    expect(Number(priceAfter)).toBeCloseTo(Number(priceBefore), -6); // equal to within a millionth of a cent
    expect(Number(await balance(vault, bob))).toBeCloseTo(Number(e18(500)) * 0.995 * 1e18 / Number(priceBefore), -8);
  });

  it("charges swap costs to the depositor, not to existing holders", async () => {
    await deposit(alice, 1000);
    const priceBefore = await vault.read("sharePrice") as bigint;
    await swap.send("setHaircut", [50n]); // the venue quotes 0.5% worse than the oracle
    await deposit(bob, 1000);
    expect(await vault.read("sharePrice") as bigint).toBeGreaterThanOrEqual(priceBefore - 1n);
    expect(await balance(vault, bob)).toBeLessThan(e18(10));
  });

  it("enforces minShares", async () => {
    await fund(alice, 1000);
    await expectRevert(vault.send("deposit", [usd(1000), e18(11)], alice), "TooFewShares");
  });

  it("rejects a venue that fills far below the oracle", async () => {
    await swap.send("setHaircut", [200n]);
    await fund(alice, 1000);
    await expectRevert(vault.send("deposit", [usd(1000), 0n], alice), "slippage");
  });
});

describe("redeem", () => {
  it("pays a pro-rata slice of every holding and of the cash", async () => {
    await deposit(alice, 1000);
    await deposit(bob, 1000);
    const supply = await vault.read("totalSupply") as bigint;
    const shares = (await balance(vault, alice)) / 4n;
    const held = await Promise.all(stocks.map((s) => balance(s, vault.address)));
    const cash = await balance(usdc, vault.address);
    await vault.send("redeem", [shares], alice);
    for (let i = 0; i < stocks.length; i++) {
      expect(await balance(stocks[i], alice)).toBe(held[i] * shares / supply);
    }
    expect(await balance(usdc, alice)).toBe(cash * shares / supply);
  });

  it("works after prices move, and even when the oracle has no price at all", async () => {
    await deposit(alice, 1000);
    await setPrice(1, 3);
    await oracle.send("setPrice", [stocks[2].address, 0n]);
    await expectRevert(vault.read("nav"), "MissingPrice");
    const shares = await balance(vault, alice);
    await vault.send("redeem", [shares], alice);
    expect(await balance(vault, alice)).toBe(0n);
    await vault.send("redeem", [await balance(vault, creator)], creator);
    for (const s of stocks) expect(await balance(s, vault.address)).toBeLessThanOrEqual(1n);
    expect(await balance(stocks[2], alice)).toBeGreaterThan(0n);
  });

  it("can't redeem more than you hold", async () => {
    await deposit(alice, 1000);
    await expectRevert(vault.send("redeem", [e18(11)], alice), "ERC20InsufficientBalance");
  });
});

describe("rebalance", () => {
  beforeEach(async () => { await deposit(alice, 1000); });

  it("does nothing while every holding is within cap plus tolerance", async () => {
    await setPrice(0, 1.03);
    expect(Number((await weights())[0])).toBeGreaterThan(2500);
    await expectRevert(vault.send("rebalance", [], keeper), "NothingToTrim");
  });

  it("trims only the over-cap holding back to exactly the cap, keeping the proceeds as cash", async () => {
    await setPrice(0, 1.6); // NVDA: 25% -> ~34.8% of NAV, a ~9.8% trim, inside the 10% automatic limit
    const navBefore = await navOf();
    const [, turnover, anyBreach, allowed] = await vault.read("proposal") as [bigint[], bigint, boolean, boolean];
    expect(anyBreach).toBe(true);
    expect(allowed).toBe(true);
    expect(Number(turnover)).toBeCloseTo(978, -1);
    const others = await Promise.all(stocks.slice(1).map((s) => balance(s, vault.address)));
    const cashBefore = await balance(usdc, vault.address);

    await vault.send("rebalance", [], keeper);

    const w = await weights();
    expect(w[0]).toBe(2500n - (w[0] < 2500n ? 1n : 0n)); // exactly the cap, never below it by more than rounding
    expect(w[0]).toBeGreaterThanOrEqual(2499n);
    expect(await Promise.all(stocks.slice(1).map((s) => balance(s, vault.address)))).toEqual(others);
    expect(await balance(usdc, vault.address)).toBeGreaterThan(cashBefore);
    expect(Number(await navOf())).toBeCloseTo(Number(navBefore), -13); // value moves, it isn't created or lost
  });

  it("needs the creator when a trim is larger than the automatic limit", async () => {
    await setPrice(0, 3);
    const [, turnover, , allowed] = await vault.read("proposal") as [bigint[], bigint, boolean, boolean];
    expect(turnover).toBeGreaterThan(1000n);
    expect(allowed).toBe(false);
    await expectRevert(vault.send("rebalance", [], keeper), "NeedsCreatorApproval");
    await vault.send("rebalance", [], creator);
    expect((await weights())[0]).toBeLessThanOrEqual(2500n);
  });

  it("needs the creator for every trim when auto-trim is off", async () => {
    vault = await createVault("manual", { ...RULES, autoTrim: false, maxAutoTradeBps: 0 });
    await deposit(bob, 1000);
    await setPrice(0, 1.6);
    await expectRevert(vault.send("rebalance", [], keeper), "NeedsCreatorApproval");
    await vault.send("rebalance", [], creator);
    expect((await weights())[0]).toBeGreaterThanOrEqual(2499n);
  });

  it("refuses a trim the venue fills too far below the oracle", async () => {
    await setPrice(0, 1.6);
    await swap.send("setHaircut", [200n]);
    await expectRevert(vault.send("rebalance", [], keeper), "slippage");
  });

  it("trims several breaching holdings in one call", async () => {
    await setPrice(0, 1.4);
    await setPrice(1, 1.4);
    await vault.send("rebalance", [], creator);
    const w = await weights();
    expect(w[0]).toBeLessThanOrEqual(2500n);
    expect(w[1]).toBeLessThanOrEqual(2500n);
    expect(w[0]).toBeGreaterThanOrEqual(2499n);
  });
});

describe("creator fee", () => {
  it("takes feeBps of each deposit's shares for the creator", async () => {
    await deposit(alice, 1000);
    const mine = await balance(vault, alice);
    const fee = await balance(vault, creator);
    expect(fee).toBeGreaterThan(0n);
    expect(fee).toBe((mine + fee) * 50n / BPS);
    expect(await vault.read("totalSupply")).toBe(mine + fee);
  });

  it("charges the same rate on later deposits and nothing as time passes", async () => {
    await deposit(alice, 1000);
    const first = await balance(vault, creator);
    chain.warp(YEAR);
    expect(await balance(vault, creator)).toBe(first);
    await deposit(bob, 1000);
    const bobs = await balance(vault, bob);
    const second = await balance(vault, creator) - first;
    expect(second).toBe((bobs + second) * 50n / BPS);
  });

  it("charges nothing on a vault with no fee", async () => {
    vault = await createVault("free", { ...RULES, feeBps: 0 });
    await deposit(alice, 1000);
    expect(await balance(vault, creator)).toBe(0n);
  });

  it("charges the creator nothing on their own deposit", async () => {
    await deposit(creator, 1000);
    expect(await balance(vault, creator)).toBe(await vault.read("totalSupply"));
  });

  it("gives the creator shares, which they redeem like anyone else", async () => {
    await deposit(alice, 1000);
    const shares = await balance(vault, creator);
    await vault.send("redeem", [shares], creator);
    expect(await balance(usdc, creator)).toBeGreaterThan(0n);
  });
});

describe("locked rules", () => {
  it("has no function that changes the basket or moves assets elsewhere", () => {
    const writes = artifact("MandateVault").abi
      .filter((item) => item.type === "function" && item.stateMutability !== "view" && item.stateMutability !== "pure")
      .map((item) => (item as { name: string }).name)
      .sort();
    expect(writes).toEqual(["approve", "deposit", "rebalance", "redeem", "transfer", "transferFrom"]);
  });

  it("exposes the basket it was published with", async () => {
    expect(await vault.read("tokens")).toEqual(stocks.map((s) => s.address));
    expect((await vault.read("targetBps") as number[]).map(Number)).toEqual(BASKET.map((b) => b.bps));
    expect(await vault.read("creator")).toBe(creator);
  });

  it("rejects rules that break the mandate", async () => {
    const bad: [string, Rules, typeof BASKET][] = [
      ["target above cap", { ...RULES, maxWeightBps: 2000 }, BASKET],
      ["fee above 5%", { ...RULES, feeBps: 501 }, BASKET],
      ["cash below floor", { ...RULES, cashFloorBps: 600 }, BASKET],
      ["auto-trim with no limit", { ...RULES, maxAutoTradeBps: 0 }, BASKET],
      ["over 100%", RULES, BASKET.map((b) => ({ ...b, bps: b.bps + 200 }))],
    ];
    for (const [id, rules, basket] of bad) await expectRevert(createVault(id, rules, basket), "InvalidRules");
  });

  it("rejects a duplicate stock", async () => {
    await expectRevert(factory.send("create", ["dup", "Dup", "D", [stocks[0].address, stocks[0].address], [1000, 1000], RULES, await permitFor(factory, "dup", creator)], creator), "InvalidRules");
  });

  describe("publish permits", () => {
    const args = (id: string) => [id, `Mandate ${id}`, "MDX", BASKET.map((_, i) => stocks[i].address), BASKET.map((b) => b.bps), RULES];

    it("refuses to publish an index ID without Mandate's permit, so nobody can squat it", async () => {
      const { privateKeyToAccount, generatePrivateKey } = await import("viem/accounts");
      const forged = await permitFor(factory, "gated", bob, 2n ** 64n, privateKeyToAccount(generatePrivateKey()));
      await expectRevert(factory.send("create", [...args("gated"), forged], bob), "InvalidPermit");
      await expectRevert(factory.send("create", [...args("gated"), { deadline: 2n ** 64n, signature: "0x" }], bob), "InvalidPermit");
      expect(await factory.read("vaultOf", [await keyOf("gated")])).toBe("0x0000000000000000000000000000000000000000");
    });

    it("binds the permit to the wallet and the index ID it was signed for", async () => {
      const forCreator = await permitFor(factory, "gated", creator);
      await expectRevert(factory.send("create", [...args("gated"), forCreator], bob), "InvalidPermit");
      await expectRevert(factory.send("create", [...args("other-id"), forCreator], creator), "InvalidPermit");
      await factory.send("create", [...args("gated"), forCreator], creator);
      expect(await chain.at("MandateVault", await factory.read("vaultOf", [await keyOf("gated")])).read("creator")).toBe(creator);
    });

    it("refuses an expired permit", async () => {
      const permit = await permitFor(factory, "late", creator, BigInt(chain.time + 60));
      chain.warp(61);
      await expectRevert(factory.send("create", [...args("late"), permit], creator), "PermitExpired");
    });

    it("accepts a permit signed by the web server's helper", async () => {
      const { signPublishPermit, publishTypedData } = await import("../../apps/dashboard/src/lib/publish-permit");
      const { recoverTypedDataAddress } = await import("viem");
      const { keccak256, toHex } = await import("viem");
      const key = keccak256(toHex("publisher")); // publisherAccount's key, as derived in evm.ts
      const now = chain.time * 1000;
      const permit = (await signPublishPermit("gated", creator, now, key, publisherAccount.address))!;
      expect(await signPublishPermit("gated", creator, now, "")).toBeNull();
      // A key that isn't the deployed factory's publisher signs nothing.
      expect(await signPublishPermit("gated", creator, now, key)).toBeNull();
      // The helper signs for the deployed factory on Base Sepolia; check the signer, then the same key on this chain.
      const { factory: deployed } = (await import("../deployments/84532.json")).default as { factory: Address };
      expect(await recoverTypedDataAddress({
        ...publishTypedData({ factory: deployed, chainId: 84532, indexId: "gated", creator, deadline: BigInt(permit.deadline) }),
        signature: permit.signature,
      })).toBe(publisherAccount.address);
      await factory.send("create", [...args("gated"), await permitFor(factory, "gated", creator, BigInt(permit.deadline))], creator);
    });

    it("matches the typed data the web server signs", async () => {
      const { hashTypedData } = await import("viem");
      const { publishTypedData } = await import("../../apps/dashboard/src/lib/publish-permit");
      const typed = publishTypedData({ factory: factory.address, chainId: 1, indexId: "gated", creator, deadline: 123n });
      expect(hashTypedData(typed)).toBe(await factory.read("publishDigest", ["gated", creator, 123n]));
      expect(await factory.read("publisher")).toBe(publisherAccount.address);
    });
  });

  it("publishes each index id once", async () => {
    await expectRevert(createVault("robots-at-work"), "AlreadyPublished");
    expect(await factory.read("vaultCount")).toBe(1n);
  });

  it("makes the publisher the creator", async () => {
    const other = await createVault("other", RULES, BASKET, bob);
    expect(await other.read("creator")).toBe(bob);
    void deployer;
  });
});

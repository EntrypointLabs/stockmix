import { beforeEach, describe, expect, it } from "vitest";
import { encodeAbiParameters, encodePacked, keccak256, parseAbiParameters, parseUnits, toHex, zeroAddress, type Address } from "viem";
import sample from "../deploy/robots-at-work.json";
import universe from "../deploy/universe.json";
import { deployAll } from "../scripts/deploy-core.mjs";
import { Chain, Reverted, account, deployAdapter, permitFor, publisherAccount, type Contract } from "./evm";

const alice = account("alice");
const bob = account("bob");
const creator = account("deployer");
const usd = (n: number) => parseUnits(String(n), 6);
const e18 = (n: number) => parseUnits(String(n), 18);

const SWAP = 0x06, SETTLE = 0x0b, SETTLE_ALL = 0x0c, TAKE_ALL = 0x0f;
const KEY = "(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)";
type Key = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };

let chain: Chain;
let usdc: Contract, oracle: Contract, venue: Contract, factory: Contract, vault: Contract, manager: Contract, router: Contract, pools: Contract;
let stocks: Record<string, Address>;
let key: Key;

async function expectRevert(promise: Promise<unknown>, reason: string) {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error, `expected revert ${reason}`).toBeInstanceOf(Reverted);
  expect((error as Reverted).reason).toBe(reason);
}

const balance = (token: Contract, who: Address) => token.read("balanceOf", [who]) as Promise<bigint>;
const buysFrom0 = () => key.currency0.toLowerCase() === usdc.address.toLowerCase();

function plan(actions: number[], params: `0x${string}`[]) {
  return encodeAbiParameters(parseAbiParameters("bytes, bytes[]"), [encodePacked(actions.map(() => "uint8"), actions), params]);
}

/** Pays in first and then swaps, as a router must for a pool that holds nothing. */
async function trade(side: "buy" | "sell", amountIn: bigint, { from = alice, min = 0n, pool = key } = {}) {
  const [tokenIn, tokenOut] = side === "buy" ? [usdc, vault] : [vault, usdc];
  const zeroForOne = (side === "buy") === buysFrom0();
  const before = await balance(tokenOut, from);
  await tokenIn.send("approve", [router.address, amountIn], from);
  await router.send("executeActions", [plan([SETTLE, SWAP, TAKE_ALL], [
    encodeAbiParameters(parseAbiParameters("address, uint256, bool"), [tokenIn.address, amountIn, true]),
    encodeAbiParameters(parseAbiParameters(`(${KEY} poolKey, bool zeroForOne, uint128 amountIn, uint128 amountOutMinimum, bytes hookData)`),
      [{ poolKey: pool, zeroForOne, amountIn, amountOutMinimum: min, hookData: "0x" }]),
    encodeAbiParameters(parseAbiParameters("address, uint256"), [tokenOut.address, min]),
  ])], from);
  return await balance(tokenOut, from) - before;
}

const quote = (side: "buy" | "sell", amountIn: bigint) =>
  pools.read("getIndicativeQuote", [key, (side === "buy") === buysFrom0(), -amountIn, "0x"]) as Promise<bigint>;

/** The hook and the PoolManager must never be left holding anything. */
async function expectNothingLeftBehind() {
  for (const holder of [pools.address, manager.address, router.address]) {
    expect(await balance(usdc, holder)).toBe(0n);
    expect(await balance(vault, holder)).toBe(0n);
    for (const stock of Object.values(stocks)) expect(await balance(chain.at("MockToken", stock), holder)).toBe(0n);
  }
}

async function publish(id: string) {
  await factory.send("create", [
    id, `Stockmix: ${id}`, "MDX", sample.holdings.map((h) => stocks[h.symbol]), sample.holdings.map((h) => h.targetBps),
    { ...sample.rules, feeBps: 50 }, await permitFor(factory, id, creator),
  ]);
  return chain.at("MandateVault", await factory.read("vaultOf", [keccak256(toHex(id))]) as Address);
}

beforeEach(async () => {
  chain = await Chain.create();
  const out = await deployAll(deployAdapter(chain), sample, universe, publisherAccount.address) as unknown as
    { usdc: Address; oracle: Address; swap: Address; factory: Address; stocks: Record<string, Address> };
  stocks = out.stocks;
  usdc = chain.at("MockUSDC", out.usdc);
  oracle = chain.at("MockOracle", out.oracle);
  venue = chain.at("MockSwap", out.swap);
  factory = chain.at("MandateFactory", out.factory);
  vault = await publish("half-percent");
  manager = await chain.deploy("PoolManager", [account("uniswap")]);
  router = await chain.deploy("MockV4Router", [manager.address]);
  pools = await chain.deployHook("MandatePools", [manager.address, factory.address]);
  await pools.send("open", ["half-percent"], bob);
  key = await pools.read("keyOf", [vault.address]) as Key;
  for (const who of [alice, bob]) await usdc.send("faucet", [usd(10_000)], who);
});

describe("opening a pool", () => {
  it("opens once for a published index, by anyone, with no liquidity", async () => {
    expect(await pools.read("isOpen", [vault.address])).toBe(true);
    await expectRevert(pools.send("open", ["half-percent"], alice), "AlreadyOpen");
    await expectNothingLeftBehind();
  });

  it("refuses an index the factory never published", async () => {
    await expectRevert(pools.send("open", ["made-up"], alice), "UnknownIndex");
  });

  it("refuses pools made behind its back", async () => {
    const fake = await chain.deploy("MockToken", ["Fake", "FAKE", 18]);
    const [currency0, currency1] = [usdc.address, fake.address].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
    await expectRevert(manager.send("initialize", [{ ...key, currency0, currency1 }, 2n ** 96n], alice), "UseOpen");
    await expectRevert(manager.send("initialize", [{ ...key, tickSpacing: 1 }, 2n ** 96n], alice), "UseOpen");
  });

  it("refuses to deploy at an address without its permission bits", async () => {
    await expectRevert(chain.deploy("MandatePools", [manager.address, factory.address]), "WrongHookAddress");
  });

  it("works whichever way round the two token addresses sort", async () => {
    const seen = new Set<boolean>();
    for (let n = 0; n < 40 && seen.size < 2; n++) {
      vault = await publish(`index-${n}`);
      const usdcFirst = BigInt(usdc.address) < BigInt(vault.address);
      if (seen.has(usdcFirst)) continue;
      seen.add(usdcFirst);
      await pools.send("open", [`index-${n}`]);
      key = await pools.read("keyOf", [vault.address]) as Key;
      const shares = await trade("buy", usd(100));
      expect(Number(shares) / 1e18).toBeCloseTo(0.995, 6);
      expect(Number(await trade("sell", shares)) / 1e6).toBeCloseTo(99.5, 2);
    }
    expect(seen.size).toBe(2);
  });
});

describe("buying", () => {
  it("gives exactly what depositing in the vault gives, and pays the creator", async () => {
    await usdc.send("approve", [vault.address, usd(1000)], bob);
    const direct = await vault.send("deposit", [usd(1000), 0n], bob) as bigint;
    const creatorBefore = await balance(vault, creator);
    const quoted = await quote("buy", usd(1000));
    const bought = await trade("buy", usd(1000));
    expect(Number(bought - direct) / 1e18).toBeCloseTo(0, 9);
    expect(Number(bought - quoted) / 1e18).toBeCloseTo(0, 9);
    expect(await balance(vault, creator)).toBeGreaterThan(creatorBefore);
    await expectNothingLeftBehind();
  });
});

describe("selling", () => {
  it("turns shares into USDC at the index's value with an empty pool", async () => {
    const shares = await trade("buy", usd(1000));
    const quoted = await quote("sell", shares);
    const out = await trade("sell", shares);
    expect(Number(out) / 1e6).toBeCloseTo(995, 2);
    expect(Number(quoted - out) / 1e6).toBeCloseTo(0, 4);
    expect(await balance(vault, alice)).toBe(0n);
    await expectNothingLeftBehind();
  });

  it("follows the stocks", async () => {
    const shares = await trade("buy", usd(1000));
    for (const { symbol, price } of universe) await oracle.send("setPrice", [stocks[symbol], e18(price * 2)]);
    const cash = 1 - sample.holdings.reduce((sum, h) => sum + h.targetBps, 0) / 10_000;
    expect(Number(await trade("sell", shares)) / 1e6).toBeCloseTo(995 * (2 - cash), 1);
  });

  it("works for shares that were never bought on Uniswap, and leaves other holders whole", async () => {
    await usdc.send("approve", [vault.address, usd(1000)], bob);
    await vault.send("deposit", [usd(1000), 0n], bob);
    await trade("buy", usd(500));
    const price = await vault.read("sharePrice") as bigint;
    await trade("sell", await balance(vault, bob), { from: bob });
    expect(Number(await vault.read("sharePrice") as bigint - price) / 1e18).toBeCloseTo(0, 6);
    expect(await vault.read("sharePrice") as bigint).toBeGreaterThanOrEqual(price - 1_000_000n);
  });

  it("enforces the seller's minimum", async () => {
    const shares = await trade("buy", usd(1000));
    await expectRevert(trade("sell", shares, { min: usd(996) }), "V4TooLittleReceived");
    expect(await balance(vault, alice)).toBe(shares);
  });

  it("charges the venue's cost to the seller and refuses a bad one", async () => {
    const shares = await trade("buy", usd(1000));
    await trade("buy", usd(1000), { from: bob });
    const price = await vault.read("sharePrice") as bigint;
    await venue.send("setHaircut", [200n]);
    await expectRevert(trade("sell", shares), "slippage");
    await venue.send("setHaircut", [50n]);
    const out = Number(await trade("sell", shares)) / 1e6;
    expect(out).toBeLessThan(992);
    expect(out).toBeGreaterThan(985);
    expect(await vault.read("sharePrice") as bigint).toBeGreaterThanOrEqual(price - 1_000_000n);
  });

  it("stops if a stock has no price, while redeeming in the vault still works", async () => {
    const shares = await trade("buy", usd(1000));
    await oracle.send("setPrice", [stocks[sample.holdings[0].symbol], 0n]);
    await expectRevert(trade("sell", shares), "MissingPrice");
    await vault.send("redeem", [shares], alice);
  });

  it("earns nothing by going round in circles", async () => {
    await trade("buy", usd(2000), { from: bob });
    const start = await balance(usdc, alice);
    for (let i = 0; i < 5; i++) await trade("sell", await trade("buy", usd(500)));
    expect(await balance(usdc, alice)).toBeLessThan(start);
  });
});

describe("what the hook refuses", () => {
  it("only answers the PoolManager", async () => {
    await expectRevert(pools.send("beforeSwap", [alice, key, { zeroForOne: true, amountSpecified: -1n, sqrtPriceLimitX96: 0n }, "0x"], alice), "NotPoolManager");
  });

  it("takes no liquidity", async () => {
    await expectRevert(pools.send("beforeAddLiquidity", [alice, key, { tickLower: -60, tickUpper: 60, liquidityDelta: 1n, salt: toHex(0, { size: 32 }) }, "0x"], alice), "LiquidityNotAllowed");
  });

  it("fails cleanly when a router swaps before paying in", async () => {
    await usdc.send("approve", [router.address, usd(10)], alice);
    const swapFirst = plan([SWAP, SETTLE_ALL, TAKE_ALL], [
      encodeAbiParameters(parseAbiParameters(`(${KEY} poolKey, bool zeroForOne, uint128 amountIn, uint128 amountOutMinimum, bytes hookData)`),
        [{ poolKey: key, zeroForOne: buysFrom0(), amountIn: usd(10), amountOutMinimum: 0n, hookData: "0x" }]),
      encodeAbiParameters(parseAbiParameters("address, uint256"), [usdc.address, usd(10)]),
      encodeAbiParameters(parseAbiParameters("address, uint256"), [vault.address, 0n]),
    ]);
    await expect(router.send("executeActions", [swapFirst], alice)).rejects.toBeInstanceOf(Reverted);
    expect(await balance(usdc, alice)).toBe(usd(10_000));
  });

  it("won't quote exact output or a pool that isn't its own", async () => {
    await expectRevert(pools.read("getIndicativeQuote", [key, true, 1n, "0x"]), "ExactOutputNotSupported");
    await expectRevert(pools.read("getIndicativeQuote", [{ ...key, hooks: zeroAddress }, true, -1n, "0x"]), "UnknownPool");
    const other = await publish("not-open");
    const otherKey = await pools.read("keyOf", [other.address]);
    await expectRevert(pools.read("getIndicativeQuote", [otherKey, true, -1n, "0x"]), "UnknownPool");
  });
});

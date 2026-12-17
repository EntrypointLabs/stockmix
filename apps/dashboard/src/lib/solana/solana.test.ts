import { describe, expect, it } from "vitest";
import { parsePrefs } from "@/lib/engine";
import { basketHistory, solanaBasket } from "./basket";
import { quotedPrice, verdictFor } from "./check";
import { parseOnchainTokens } from "./coingecko";
import { balancesByMint, parseMint, type MintAccount } from "./rpc";
import { ticker } from "./stocks";
import type { Controls, SolanaStock } from "./types";

const controls: Controls = { decimals: 8, multiplier: 1, paused: false, canPause: true, canFreeze: true, canMint: true, canMove: true };
const stock = (over: Partial<SolanaStock> = {}): SolanaStock => ({
  symbol: "NVDA", token: "NVDAx", name: "NVIDIA", address: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", icon: null,
  price: 127.8, coinId: "nvidia-xstock", volume24h: 1, change24h: 0, marketPrice: 127.69,
  pool: { price: 127.75, liquidity: 3_900_000, volume24h: 4_700_000 }, controls, ...over,
});

describe("verdictFor", () => {
  it("passes a deep market at a fair price", () => expect(verdictFor(stock()).verdict).toBe("ok"));
  it("flags a small market", () =>
    expect(verdictFor(stock({ pool: { price: 127.75, liquidity: 40_000, volume24h: 0 } })).verdict).toBe("thin"));
  it("blocks an empty market", () =>
    expect(verdictFor(stock({ pool: { price: 127.75, liquidity: 900, volume24h: 0 } })).verdict).toBe("blocked"));
  it("blocks a price well above the market", () =>
    expect(verdictFor(stock({ pool: { price: 140, liquidity: 3_900_000, volume24h: 0 } })).verdict).toBe("blocked"));
  it("blocks a paused token", () => expect(verdictFor(stock({ controls: { ...controls, paused: true } })).verdict).toBe("blocked"));
  it("says nothing it hasn't checked", () => {
    expect(verdictFor(stock({ pool: null })).verdict).toBe("unchecked");
    expect(verdictFor(stock({ controls: null })).verdict).toBe("unchecked");
  });
});

it("prices a quote in shares, applying the token's multiplier", () => {
  const { shares, price } = quotedPrice(10, "7809547", { decimals: 8, multiplier: 1.0028 });
  expect(shares).toBeCloseTo(0.078314, 5);
  expect(price).toBeCloseTo(127.69, 1);
});

it("reads a Token-2022 mint's controls and the multiplier in force", () => {
  const account = { data: { parsed: { info: {
    decimals: 8, freezeAuthority: "a", mintAuthority: "b",
    extensions: [
      { extension: "scaledUiAmountConfig", state: { multiplier: "1.001", newMultiplier: "1.002", newMultiplierEffectiveTimestamp: 100 } },
      { extension: "pausableConfig", state: { paused: false } },
      { extension: "permanentDelegate", state: { delegate: "c" } },
    ],
  } } } } satisfies MintAccount;
  expect(parseMint(account, 200)).toEqual({ ...controls, multiplier: 1.002 });
  expect(parseMint(account, 50)?.multiplier).toBe(1.001);
  expect(parseMint(null)).toBeNull();
});

it("reads pool price and liquidity, skipping tokens without a market", () => {
  const attributes = (address: string, price: string | null) =>
    ({ attributes: { address, price_usd: price, total_reserve_in_usd: "3972482.66", volume_usd: { h24: "4724140.49" } } });
  expect(parseOnchainTokens({ data: [attributes("a", "127.75"), attributes("b", null)] }))
    .toEqual({ a: { price: 127.75, liquidity: 3972482.66, volume24h: 4724140.49 } });
});

it("maps xStock symbols to share tickers", () => {
  expect(ticker("nvdax")).toBe("NVDA");
  expect(ticker("brk.bx")).toBe("BRK.B");
});

it("builds a basket without tokens that fail the check", () => {
  const stocks = [stock(), stock({ symbol: "AMD", name: "AMD", controls: { ...controls, paused: true } })];
  const basket = solanaBasket(parsePrefs("AI and chips, max 60% per company", stocks), stocks);
  expect(basket.holdings.map((h) => h.symbol)).toEqual(["NVDA"]);
  expect(basket.flags[0]).toMatchObject({ title: "Left out AMD", detail: "The issuer has paused this token." });
});

it("leaves out a stock asked for by name when it fails the check", () => {
  const stocks = [stock({ controls: { ...controls, paused: true } }), stock({ symbol: "AMD", name: "Advanced Micro Devices" })];
  const basket = solanaBasket(parsePrefs("NVIDIA and Advanced Micro Devices", stocks), stocks);
  expect(basket.holdings.map((h) => h.symbol)).toEqual(["AMD"]);
  expect(basket.flags[0]).toMatchObject({ title: "Left out NVIDIA", detail: "The issuer has paused this token." });
});

it("adds up a stock held in several token accounts", () => {
  const account = (mint: string, uiAmount: number | null) => ({ mint, tokenAmount: { uiAmount } });
  expect(balancesByMint([account("a", 2), account("a", 0), account("b", null), account("a", 0.5)])).toEqual({ a: 2.5, b: 0 });
});

it("backtests a basket with its cash held flat", () => {
  const values = basketHistory([{ symbol: "A", weight: 0.5 }], 0.5, { A: [10, 20] });
  expect(values).toEqual([1, 1.5]);
  expect(basketHistory([{ symbol: "A", weight: 1 }], 0, {})).toBeNull();
});

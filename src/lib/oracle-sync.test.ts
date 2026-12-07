import { describe, expect, it } from "vitest";
import { parseUnits } from "viem";
import { stalePrices } from "./oracle-sync";

const stocks = { NVDA: "0x0000000000000000000000000000000000000001", TSLA: "0x0000000000000000000000000000000000000002" } as const;

describe("oracle sync", () => {
  it("updates only prices that moved more than a quarter of a percent", () => {
    const onchain = new Map([["NVDA", parseUnits("100", 18)], ["TSLA", parseUnits("200", 18)]]);
    const stale = stalePrices(new Map([["NVDA", 100.2], ["TSLA", 201]]), onchain, stocks);
    expect(stale).toEqual([[stocks.TSLA, parseUnits("201", 18)]]);
  });

  it("sets a price the oracle doesn't have yet and skips stocks with no live price", () => {
    const stale = stalePrices(new Map([["NVDA", 50]]), new Map(), stocks);
    expect(stale).toEqual([[stocks.NVDA, parseUnits("50", 18)]]);
  });
});

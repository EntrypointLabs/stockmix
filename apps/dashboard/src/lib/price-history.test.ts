import { describe, expect, it } from "vitest";
import { HISTORY_DAYS } from "./history";
import { readCloses } from "./price-history";

describe("readCloses", () => {
  it("scales a long series so the latest close is 1", () => {
    const { close, history } = readCloses(Array.from({ length: 127 }, (_, i) => 100 + i))!;
    expect(close).toBe(226);
    expect(history).toHaveLength(HISTORY_DAYS);
    expect(history!.at(-1)).toBe(1);
  });

  it("holds a recent listing flat before its first close", () => {
    const { history } = readCloses([...Array(30).fill(50), 100])!;
    expect(history).toHaveLength(HISTORY_DAYS);
    expect(history![0]).toBe(0.5);
  });

  it("prices a stock too new for a chart, and skips gaps", () => {
    expect(readCloses([null, 10, null, 12, null])).toEqual({ close: 12 });
  });

  it("rejects an answer with no prices", () => {
    expect(readCloses([null, 0, -1])).toBeNull();
    expect(readCloses(undefined)).toBeNull();
  });
});

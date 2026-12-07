import { describe, expect, it } from "vitest";
import { currentFee, FEE_NOTICE_MS, feeBpsSchema, MAX_FEE_BPS, parseFeePercent, planFeeChange, upcomingFee } from "./fees";

describe("creator fee input", () => {
  it("reads any percentage from 0 to 5 with up to two decimals", () => {
    expect(parseFeePercent("0")).toBe(0);
    expect(parseFeePercent("0.5")).toBe(50);
    expect(parseFeePercent("0.75%")).toBe(75);
    expect(parseFeePercent(".25")).toBe(25);
    expect(parseFeePercent("1.2")).toBe(120);
    expect(parseFeePercent("5")).toBe(500);
    expect(parseFeePercent("5.00")).toBe(500);
  });

  it("rejects more than 5%, more than two decimals, negatives and text", () => {
    for (const text of ["5.01", "6", "10", "0.125", "-1", "", "abc", "1.2.3", "1e2"]) {
      expect(parseFeePercent(text), text).toBeNull();
    }
  });

  it("is enforced server-side in basis points", () => {
    expect(MAX_FEE_BPS).toBe(500);
    expect(feeBpsSchema.safeParse(500).success).toBe(true);
    expect(feeBpsSchema.safeParse(375).success).toBe(true);
    expect(feeBpsSchema.safeParse(501).success).toBe(false);
    expect(feeBpsSchema.safeParse(-1).success).toBe(false);
    expect(feeBpsSchema.safeParse(12.5).success).toBe(false);
  });
});

describe("editing the fee after publishing", () => {
  const now = Date.UTC(2026, 11, 3, 12);
  const index = { mandate: { feeBps: 50 }, feeChange: null };

  it("applies a cut immediately", () => {
    const plan = planFeeChange(index, 25, now);
    expect(plan).toMatchObject({ feeBps: 25, feeChange: null });
    expect("text" in plan && plan.text).toContain("lowered the fee from 0.5% to 0.25%");
  });

  it("schedules a rise after the notice period, keeping the old fee until then", () => {
    const plan = planFeeChange(index, 150, now);
    if ("error" in plan) throw new Error(plan.error);
    expect(plan.feeBps).toBe(50);
    expect(plan.feeChange).toEqual({ bps: 150, at: now + FEE_NOTICE_MS });
    expect(plan.text).toContain("Orders placed before then pay 0.5%");
    const scheduled = { mandate: { feeBps: plan.feeBps }, feeChange: plan.feeChange };
    expect(currentFee(scheduled, now + FEE_NOTICE_MS - 1)).toBe(50);
    expect(currentFee(scheduled, now + FEE_NOTICE_MS)).toBe(150);
    expect(upcomingFee(scheduled, now + FEE_NOTICE_MS)).toBeNull();
  });

  it("cancels a scheduled rise when the current fee is set again, and cuts replace it", () => {
    const scheduled = { mandate: { feeBps: 50 }, feeChange: { bps: 150, at: now + FEE_NOTICE_MS } };
    expect(planFeeChange(scheduled, 50, now + 1)).toMatchObject({ feeBps: 50, feeChange: null });
    expect(planFeeChange(scheduled, 10, now + 1)).toMatchObject({ feeBps: 10, feeChange: null });
  });

  it("measures a new change from the fee in force, after a rise has taken effect", () => {
    const risen = { mandate: { feeBps: 50 }, feeChange: { bps: 150, at: now } };
    expect(planFeeChange(risen, 100, now + 1)).toMatchObject({ feeBps: 100, feeChange: null });
  });

  it("refuses fees out of range and no-op edits", () => {
    expect(planFeeChange(index, 501, now)).toHaveProperty("error");
    expect(planFeeChange(index, 1.5, now)).toHaveProperty("error");
    expect(planFeeChange(index, 50, now)).toHaveProperty("error");
  });
});

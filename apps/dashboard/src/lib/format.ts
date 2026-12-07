export const usd = (x: number, digits = 2) =>
  x.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

export const compactUsd = (x: number) =>
  x >= 1000
    ? "$" + x.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })
    : usd(x);

export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;

export const signedPct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`;

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Display configured percentages with their precision, without trailing zeroes. */
export const exactPct = (x: number) =>
  `${(x * 100).toLocaleString("en-US", { maximumFractionDigits: 2, useGrouping: false })}%`;

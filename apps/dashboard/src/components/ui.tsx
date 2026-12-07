import type { ReactNode } from "react";
import { exactPct, signedPct } from "@/lib/format";
import type { Stock } from "@/lib/universe";

export function Tray({
  label,
  aside,
  children,
  className = "",
}: {
  label?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`overflow-hidden rounded-2xl border border-line bg-panel ${className}`}>
      {label && (
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 text-[15px] font-semibold sm:px-5">
          <h2>{label}</h2>
          {aside && <span className="text-[13px] font-normal text-ink-3">{aside}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

export function StockIcon({ stock, size = 28 }: { stock?: Stock; size?: number }) {
  if (!stock?.icon)
    return (
      <span
        className="grid shrink-0 place-items-center rounded-full bg-tray text-[10px] font-semibold text-ink-2"
        style={{ width: size, height: size }}
      >
        {stock?.symbol.slice(0, 2) ?? "?"}
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={stock.icon}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-full bg-panel ring-1 ring-line"
      style={{ width: size, height: size }}
    />
  );
}

/** Shade for the nth slice of an index, darkest first, in the index's own hue. */
export const sliceColor = (hue: number, i: number, n: number) =>
  `oklch(${0.42 + (0.46 * i) / Math.max(1, n - 1 || 1)} ${0.13 - 0.07 * (i / Math.max(1, n))} ${hue})`;

/** The index's logo: a ring drawn from its own weights. */
export function IndexMark({
  weights,
  hue,
  size = 36,
}: {
  weights: number[];
  hue: number;
  size?: number;
}) {
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const stops = weights.reduce<{ at: number; parts: string[] }>(
    (acc, w, i) => {
      const end = acc.at + (w / total) * 100;
      acc.parts.push(`${sliceColor(hue, i, weights.length)} ${acc.at}% ${end}%`);
      return { at: end, parts: acc.parts };
    },
    { at: 0, parts: [] },
  ).parts;
  return (
    <span
      aria-hidden
      className="block shrink-0 rounded-full"
      style={{
        width: size,
        height: size,
        background: `conic-gradient(${stops.join(",")})`,
        mask: "radial-gradient(circle, transparent 34%, #000 35%)",
        WebkitMask: "radial-gradient(circle, transparent 34%, #000 35%)",
      }}
    />
  );
}

export function WeightBar({
  parts,
  cash,
  hue,
  cap,
  height = 10,
}: {
  parts: { symbol: string; weight: number }[];
  cash: number;
  hue: number;
  cap?: number;
  height?: number;
}) {
  return (
    <div
      className="flex w-full gap-[2px] overflow-hidden rounded-full"
      style={{ height }}
      role="img"
      aria-label={parts.map((p) => `${p.symbol} ${exactPct(p.weight)}`).join(", ") + `, cash ${exactPct(cash)}`}
    >
      {parts.map((p, i) => (
        <span
          key={p.symbol}
          title={`${p.symbol} ${exactPct(p.weight)}`}
          className="h-full transition-[flex-grow] duration-500"
          style={{
            flexGrow: p.weight,
            flexBasis: 0,
            background: cap && p.weight > cap + 0.01 ? "var(--brand)" : sliceColor(hue, i, parts.length),
          }}
        />
      ))}
      {cash > 0 && (
        <span title={`Cash ${exactPct(cash)}`} className="h-full bg-ink/10" style={{ flexGrow: cash, flexBasis: 0 }} />
      )}
    </div>
  );
}

export function Delta({ value, className = "" }: { value: number; className?: string }) {
  const up = value >= 0;
  return (
    <span className={`num inline-flex items-center gap-1 ${up ? "text-up" : "text-down"} ${className}`}>
      <svg width="8" height="7" viewBox="0 0 8 7" aria-hidden className={up ? "" : "rotate-180"}>
        <path d="M4 0l4 7H0z" fill="currentColor" />
      </svg>
      {signedPct(value).replace(/^[+−]/, "")}
    </span>
  );
}

export function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full bg-tray px-2.5 py-1 text-[12px] font-medium text-ink-2">
      {children}
    </span>
  );
}

export function Pills<T extends string | number>({
  options,
  value,
  onChange,
  size = "sm",
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  size?: "sm" | "lg";
}) {
  return (
    <div className="flex w-fit max-w-full shrink-0 gap-1 overflow-x-auto">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={
              size === "lg"
                ? `whitespace-nowrap rounded-full px-3.5 py-1.5 text-[19px] font-medium tracking-[-0.01em] transition-colors sm:text-[21px] ${on ? "bg-tray text-ink" : "text-ink-3 hover:text-ink"}`
                : `num whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${on ? "bg-brand-wash text-brand" : "text-ink-2 hover:bg-tray hover:text-ink"}`
            }
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${on ? "bg-brand" : "bg-ink/20"}`}
    >
      <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-4" : ""}`} />
    </button>
  );
}

export const BUY_BUTTON =
  "h-12 w-full rounded-full bg-brand text-[15px] font-semibold text-white transition-[transform,opacity,background-color] hover:bg-brand-deep active:scale-[0.98] disabled:opacity-35";

export const QUIET_BUTTON =
  "h-11 w-full rounded-full text-[14px] font-semibold text-ink transition-colors hover:bg-tray";

/** A small ⓘ that shows a short explanation on hover or focus, so labels can stay short (Coinbase-style). */
export function Info({ text, label }: { text: string; label: string }) {
  return (
    <span className="group relative inline-flex align-middle">
      <button type="button" aria-label={`About ${label}`} className="grid h-4 w-4 place-items-center rounded-full text-ink-3 transition-colors hover:text-ink focus-visible:text-ink">
        <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M8 7.2v4M8 4.8v.01" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      </button>
      <span role="tooltip" className="pointer-events-none invisible absolute bottom-[calc(100%+6px)] left-1/2 z-30 w-56 -translate-x-1/2 rounded-lg bg-ink px-3 py-2 text-[12px] font-normal leading-snug text-paper opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
        {text}
      </span>
    </span>
  );
}

/** Underlined tab row; the active tab is marked in brand red. */
export function Tabs<T extends string>({ tabs, value, onChange, label, className = "" }: {
  tabs: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={`flex gap-1 overflow-x-auto border-b border-line ${className}`}>
      {tabs.map((t) => {
        const on = t.value === value;
        return (
          <button key={t.value} type="button" role="tab" aria-selected={on} onClick={() => onChange(t.value)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 pb-2.5 pt-1 text-[14px] font-semibold transition-colors ${on ? "border-brand text-ink" : "border-transparent text-ink-3 hover:text-ink"}`}>
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

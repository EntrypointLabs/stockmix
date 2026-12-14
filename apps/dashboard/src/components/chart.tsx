"use client";

import { useId, type ReactNode } from "react";

function points(values: number[], w: number, h: number, pad: number) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values.map((v, i) => [
    (i / (values.length - 1)) * w,
    pad + (1 - (v - min) / span) * (h - pad * 2),
  ]);
}

const toPath = (pts: number[][]) =>
  pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("");

export const trendColor = (values: number[]) =>
  values[values.length - 1] >= values[0] ? "var(--up-line)" : "var(--down-line)";

export function Spark({
  values,
  width = 120,
  height = 36,
  fill = false,
  className = "",
}: {
  values: number[];
  width?: number;
  height?: number;
  fill?: boolean;
  className?: string;
}) {
  const id = useId();
  const color = trendColor(values);
  const pts = points(values, width, height, 3);
  const line = toPath(pts);
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={`block overflow-visible ${className}`}
      aria-hidden
    >
      {fill && (
        <>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: color, stopOpacity: 0.16 }} />
              <stop offset="1" style={{ stopColor: color, stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          <path d={`${line}L${width} ${height}L0 ${height}Z`} fill={`url(#${id})`} />
        </>
      )}
      <path d={line} fill="none" style={{ stroke: color }} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      {!fill && <circle cx={lx} cy={ly} r="2.2" style={{ fill: color }} />}
    </svg>
  );
}

/** Axis-free price chart. Hovering reports the day under the pointer so the header can show its value. */
export function PriceChart({
  values,
  hover,
  onHover,
  height = 300,
  fill = true,
  label,
}: {
  values: number[];
  hover: number | null;
  onHover: (i: number | null) => void;
  height?: number;
  /** Shade under the line. Off gives the bare line Robinhood-style charts use. */
  fill?: boolean;
  /** Text shown above the cursor, such as the hovered day's date. */
  label?: (i: number) => string;
}) {
  const id = useId();
  const W = 1000;
  const color = trendColor(values);
  const pts = points(values, W, height, 14);
  const line = toPath(pts);
  const baseline = pts[0][1];
  const at = hover != null ? pts[Math.min(hover, pts.length - 1)] : null;

  return (
    <div
      className="relative w-full touch-none select-none"
      style={{ height }}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
        onHover(Math.round(ratio * (values.length - 1)));
      }}
      onPointerLeave={() => onHover(null)}
    >
      <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="block h-full w-full overflow-visible" aria-hidden>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: color, stopOpacity: 0.12 }} />
            <stop offset="1" style={{ stopColor: color, stopOpacity: 0 }} />
          </linearGradient>
        </defs>
        {fill && <path d={`${line}L${W} ${height}L0 ${height}Z`} fill={`url(#${id})`} />}
        <line x1="0" x2={W} y1={baseline} y2={baseline} style={{ stroke: "var(--ink)" }} strokeOpacity="0.35" strokeDasharray="1 6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        <path d={line} fill="none" style={{ stroke: color }} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {at && (
        <>
          <span className="pointer-events-none absolute inset-y-0 w-px bg-ink/25" style={{ left: `${(at[0] / W) * 100}%` }} />
          <span
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-paper"
            style={{ left: `${(at[0] / W) * 100}%`, top: at[1], background: color }}
          />
          {label && hover != null && (
            <span
              className="num pointer-events-none absolute -top-6 whitespace-nowrap text-[12px] font-medium text-ink-3"
              style={{ left: `clamp(0px, calc(${(at[0] / W) * 100}% - 28px), calc(100% - 56px))` }}
            >
              {label(Math.min(hover, values.length - 1))}
            </span>
          )}
        </>
      )}
    </div>
  );
}

/** A price line with things pinned to it, such as the face of someone who bought that day. */
export function PinnedChart({ values, pins, height }: {
  values: number[]; height: number; pins: { key: string; i: number; size: number; mark: ReactNode }[];
}) {
  const id = useId();
  const W = 1000;
  const color = trendColor(values);
  const inset = Math.max(0, ...pins.map((pin) => pin.size)) / 2 + 2;
  const pts = points(values, W, height, inset);
  const line = toPath(pts);
  return (
    <div className="relative" style={{ height, marginRight: inset }} aria-hidden>
      <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="block h-full w-full overflow-visible">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: color, stopOpacity: 0.14 }} />
            <stop offset="1" style={{ stopColor: color, stopOpacity: 0 }} />
          </linearGradient>
        </defs>
        <path d={`${line}L${W} ${height}L0 ${height}Z`} fill={`url(#${id})`} />
        <path d={line} fill="none" style={{ stroke: color }} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {pins.map((pin) => (
        <span key={pin.key} className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-panel"
          style={{ left: `${(pts[pin.i][0] / W) * 100}%`, top: pts[pin.i][1] }}>{pin.mark}</span>
      ))}
    </div>
  );
}

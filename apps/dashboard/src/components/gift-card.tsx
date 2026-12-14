import type { ReactNode } from "react";
import type { CardDesign, CardDetail, CardFace } from "@/lib/cards";
import { Mark } from "./nav";
import styles from "./gift-card.module.css";

type Pattern = "rings" | "strata" | "rays" | "tiles";

/** A card keeps its own colours in both palettes, like a printed object. `ramp` runs dark to light. */
export const DESIGNS: Record<CardDesign, { label: string; bg: string; ink: string; muted: string; ramp: string[]; pattern: Pattern }> = {
  signal: { label: "Red rings", bg: "#b5262d", ink: "#fff", muted: "#ffd3cf", ramp: ["#5f0c12", "#8d1a21", "#e5484d", "#ff8d80", "#ffcabd"], pattern: "rings" },
  cobalt: { label: "Blue layers", bg: "#1c39c9", ink: "#fff", muted: "#cddaff", ramp: ["#0c1a6b", "#2346e8", "#5c84ff", "#9dbbff", "#dbe6ff"], pattern: "strata" },
  marigold: { label: "Yellow rays", bg: "#ffbe2e", ink: "#2b1600", muted: "#6b3c00", ramp: ["#9c3d00", "#e06a00", "#ff9a24", "#ffd566", "#fff1c4"], pattern: "rays" },
  leaf: { label: "Green tiles", bg: "#0c5c40", ink: "#fff", muted: "#c3ecd2", ramp: ["#052f21", "#168a5b", "#54c488", "#a6e6b1", "#e6fad3"], pattern: "tiles" },
  violet: { label: "Purple rays", bg: "#5227b5", ink: "#fff", muted: "#e0d2ff", ramp: ["#270d66", "#7140e8", "#a07bff", "#cbb3ff", "#f0e8ff"], pattern: "rays" },
  ink: { label: "Black rings", bg: "#15171c", ink: "#fff", muted: "#c3c8d2", ramp: ["#2c313b", "#545c6d", "#8892a6", "#bfc7d5", "#eef1f6"], pattern: "rings" },
};

export type CardContent = {
  faces: CardFace[]; cents: number; design: CardDesign; to: string; from: string; message: string; details: CardDetail[];
};

const W = 500;
const H = 420;

export const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });

/** Where each slice starts and ends, 0 to 1, for a basket's weights. Cash is the part left over, in the lightest shade. */
function slices(weights: number[]) {
  const invested = weights.reduce((sum, weight) => sum + weight, 0);
  const all = invested < 0.999 ? [...weights, 1 - invested] : weights;
  const total = Math.max(invested, 1);
  let at = 0;
  return all.map((weight) => { const from = at; at += weight / total; return { from, to: at }; });
}

const point = (cx: number, cy: number, r: number, turn: number) =>
  `${(cx + r * Math.cos(turn * 2 * Math.PI)).toFixed(1)} ${(cy + r * Math.sin(turn * 2 * Math.PI)).toFixed(1)}`;

function wedge(cx: number, cy: number, r: number, from: number, to: number) {
  return `M${cx} ${cy}L${point(cx, cy, r, from)}A${r} ${r} 0 ${to - from > 0.5 ? 1 : 0} 1 ${point(cx, cy, r, to)}Z`;
}

/** Splits a rectangle into areas in proportion to the slices, cutting the longer side each time. */
function tiles(sizes: number[], x: number, y: number, w: number, h: number): { x: number; y: number; w: number; h: number }[] {
  if (sizes.length === 1) return [{ x, y, w, h }];
  const total = sizes.reduce((a, b) => a + b, 0);
  let split = 1;
  let first = sizes[0];
  while (split < sizes.length - 1 && first < total / 2) first += sizes[split++];
  const share = first / total;
  return w >= h
    ? [...tiles(sizes.slice(0, split), x, y, w * share, h), ...tiles(sizes.slice(split), x + w * share, y, w * (1 - share), h)]
    : [...tiles(sizes.slice(0, split), x, y, w, h * share), ...tiles(sizes.slice(split), x, y + h * share, w, h * (1 - share))];
}

/** The artwork is the basket: each shape's size is one holding's weight, so every index draws its own card. */
function Art({ weights, design, hub }: { weights: number[]; design: CardDesign; hub: boolean }) {
  const { ramp, pattern, bg } = DESIGNS[design];
  const parts = slices(weights);
  const fill = (i: number) => ramp[Math.round((i * (ramp.length - 1)) / Math.max(1, parts.length - 1))];
  const rects = pattern === "tiles" ? tiles(parts.map((part) => part.to - part.from), 0, 0, W, H) : [];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
      {parts.map(({ from, to }, i) => {
        if (pattern === "rings") return <path key={i} d={wedge(250, 210, 360, from - 0.25, Math.min(to, from + 0.9999) - 0.25)} fill={fill(i)} />;
        if (pattern === "rays") return <path key={i} d={wedge(250, H + 10, 620, 0.5 + from / 2, 0.5 + to / 2)} fill={fill(i)} />;
        if (pattern === "tiles") return <rect key={i} {...{ x: rects[i].x, y: rects[i].y, width: rects[i].w + 0.5, height: rects[i].h + 0.5 }} fill={fill(i)} />;
        const y = from * H;
        return <path key={i} d={`M0 ${y + (i ? 34 : 0)}C140 ${y - 44} 300 ${y + 74} ${W} ${y - (i ? 26 : 0)}V${H}H0Z`} fill={fill(i)} />;
      })}
      {hub && pattern === "rings" && <circle cx="250" cy="210" r="92" fill={bg} />}
      {hub && pattern === "rays" && <circle cx="250" cy={H + 10} r="96" fill={bg} />}
    </svg>
  );
}

/** A mystery card shows equal slices, one per index inside, so the art never hints at what's likelier. */
const artWeights = (faces: CardFace[]) => faces.length > 1 ? faces.map(() => 1 / faces.length) : faces[0]?.weights ?? [0.4, 0.25, 0.2, 0.15];

export function GiftCard({ card, side = "front", flat = false, print = false, qr, hidden = false }: {
  card: CardContent; side?: "front" | "back";
  /** Draw only `side`, without the 3D turn. */
  flat?: boolean;
  /** Name the stocks by ticker. Their logos' host forbids reading the pixels, which would fail the saved image. */
  print?: boolean;
  /** QR code of the claim link, as SVG markup. */
  qr?: string;
  hidden?: boolean;
}) {
  const { bg, ink, muted } = DESIGNS[card.design];
  const mystery = card.faces.length > 1;
  const back = side === "back";
  const text = card.message || "Here’s a piece of the market, from me to you.";
  return (
    <div className={`${styles.card} ${flat ? styles.flat : ""} ${back && !flat ? styles.back : ""}`} aria-hidden={hidden || undefined}>
      <div className={styles.turn}>
        {(!flat || !back) && (
          <div className={styles.face} style={{ background: bg, color: ink }} aria-hidden={back || undefined}>
            <div className={styles.art}>
              <Art weights={artWeights(card.faces)} design={card.design} hub={!mystery} />
              {mystery && <span className={styles.question} style={{ background: bg }} aria-hidden>?</span>}
            </div>
            <div className={styles.panel}>
              <div className={styles.row}>
                <span className={styles.amount}>{money(card.cents)}</span>
                <span className={styles.mark}><Mark /></span>
              </div>
              <p className={styles.name}>{mystery ? "Mystery index" : card.faces[0]?.name ?? "Pick an index"}</p>
              <div className={styles.row} style={{ marginTop: "4cqw", minHeight: "10cqw" }}>
                <span className={styles.from} style={{ color: muted }}>
                  {card.to ? `For ${card.to}` : mystery ? `1 of ${card.faces.length} inside` : ""}
                </span>
                {!mystery && (print
                  ? <span className={styles.from}>{card.faces[0]?.stocks.map((stock) => stock.symbol).join(" ")}</span>
                  : <Logos face={card.faces[0]} />)}
              </div>
            </div>
          </div>
        )}
        {(!flat || back) && (
          <div className={`${styles.face} ${styles.reverse}`} style={{ background: bg, color: ink }} aria-hidden={!back || undefined}>
            <p className={styles.message} style={{ fontSize: text.length > 90 ? (card.details.length > 2 ? "5.8cqw" : "7cqw") : text.length > 45 ? "8.6cqw" : "11cqw" }}>{text}</p>
            {card.from && <p className={styles.from} style={{ marginTop: "4cqw" }}>From {card.from}</p>}
            {card.details.length > 0 && (
              <dl className={styles.details}>
                {card.details.map((detail, i) => (
                  <div key={i}><dt style={{ color: muted }}>{detail.trait_type}</dt><dd>{detail.value}</dd></div>
                ))}
              </dl>
            )}
            {qr && (
              <div className={styles.scan}>
                <span className={styles.qr} role="img" aria-label="QR code that opens this card" dangerouslySetInnerHTML={{ __html: qr }} />
                <span>Scan to open your card</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Logos({ face }: { face?: CardFace }): ReactNode {
  if (!face) return null;
  return (
    <span className={styles.logos}>
      {/* eslint-disable-next-line @next/next/no-img-element -- remote token logos, as in StockIcon */}
      {face.stocks.filter((stock) => stock.icon).map((stock) => <img key={stock.symbol} src={stock.icon!} alt={stock.symbol} />)}
    </span>
  );
}

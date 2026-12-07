import { ImageResponse } from "next/og";
import { readPublicIndex } from "@/lib/desk-db";
import { syncedRead } from "@/lib/desk-sync";
import { feeLabel } from "@/lib/fees";
import { exactPct } from "@/lib/format";
import { getStocks } from "@/lib/stocks";
import { MOONCAP } from "@mandate/brand";

export const alt = "A stock index on Stockmix";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * The share card for an index link. Like the page's metadata it is drawn from the signed-out view, and shows
 * only the name, the creator and the published rules, never the holdings.
 */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const index = await getStocks().then((stocks) => syncedRead(() => readPublicIndex(id, stocks))).catch(() => null);
  const hue = index?.hue ?? 150;
  const rules = index ? [
    ["Max per company", exactPct(index.mandate.maxWeight)],
    ["Cash floor", exactPct(index.mandate.cashFloor)],
    ["Creator fee", feeLabel(index.mandate.feeBps)],
  ] : [];
  return new ImageResponse(
    (
      <div style={{
        width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between",
        padding: 72, background: "#fbfaf7", color: "#17171a", fontFamily: "sans-serif",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 30 }}>
          <div style={{ display: "flex", alignItems: "center", fontWeight: 700 }}>
            <svg width="40" height="40" viewBox={MOONCAP.viewBox} style={{ marginRight: 12 }}><path fill="#17171a" fillRule="evenodd" d={MOONCAP.path} /></svg>
            Stockmix
          </div>
          <div style={{ display: "flex", color: "#6b6b70" }}>Stock indexes with rules the contract enforces</div>
        </div>
        <div style={{ display: "flex", alignItems: "center" }}>
          <div style={{ display: "flex", width: 120, height: 120, borderRadius: 32, marginRight: 40, background: `linear-gradient(135deg, hsl(${hue} 70% 55%), hsl(${(hue + 40) % 360} 75% 40%))` }} />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 84, fontWeight: 700, letterSpacing: -2 }}>{index?.name ?? "Stockmix"}</div>
            <div style={{ display: "flex", fontSize: 36, color: "#6b6b70" }}>{index ? `by @${index.creator}` : "Build, publish and buy stock indexes"}</div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex" }}>
            {rules.map(([label, value]) => (
              <div key={label} style={{ display: "flex", flexDirection: "column", marginRight: 64 }}>
                <div style={{ display: "flex", fontSize: 26, color: "#6b6b70" }}>{label}</div>
                <div style={{ display: "flex", fontSize: 44, fontWeight: 700 }}>{value}</div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", fontSize: 26, color: "#6b6b70" }}>Rules locked at publish · Redeem any time</div>
        </div>
      </div>
    ),
    size,
  );
}

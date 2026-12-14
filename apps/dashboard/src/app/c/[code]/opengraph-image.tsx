import { ImageResponse } from "next/og";
import { DESIGNS, money } from "@/components/gift-card";
import { cardCode } from "@/lib/cards";
import { readCard } from "@/lib/cards-db";
import { syncedRead } from "@/lib/desk-sync";
import { getStocks } from "@/lib/stocks";
import { MOONCAP } from "@mandate/brand";

export const alt = "A sealed Stockmix card";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** What a chat shows for a card's link: the sealed pack, who it's from and what it's worth, never the message. */
export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const card = cardCode.safeParse(code).success
    ? await getStocks().then((stocks) => syncedRead(() => readCard(code, null, stocks))).catch(() => null) : null;
  const { bg, ink, ramp } = DESIGNS[card?.design ?? "signal"];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", background: ramp[4], color: "#0a0b0d", fontFamily: "sans-serif", overflow: "hidden" }}>
        <div style={{ display: "flex", flexDirection: "column", width: 660, paddingLeft: 80 }}>
          <div style={{ display: "flex", fontSize: 40 }}>{card ? `@${card.sender} sent you` : "Stockmix"}</div>
          <div style={{ display: "flex", fontSize: card ? 190 : 84, fontWeight: 700, letterSpacing: card ? -10 : -3, lineHeight: 1.05 }}>{card ? money(card.cents) : "Stock indexes, as cards"}</div>
          <div style={{ display: "flex", fontSize: 40, marginTop: 10 }}>{card ? "Tear it open" : ""}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", width: 400, height: 560, marginLeft: 50, marginTop: 170, transform: "rotate(6deg)", background: bg, color: ink, borderRadius: 14 }}>
          <div style={{ display: "flex", height: 76, borderBottom: `3px dashed ${ink}` }} />
          <div style={{ display: "flex", flex: 1, flexDirection: "column", alignItems: "center", paddingTop: 90 }}>
            <svg width="170" height="170" viewBox={MOONCAP.viewBox}><path fill={ink} fillRule="evenodd" d={MOONCAP.path} /></svg>
            {card?.to ? <div style={{ display: "flex", marginTop: 20, fontSize: 40, fontWeight: 700 }}>{`For ${card.to}`}</div> : null}
          </div>
        </div>
      </div>
    ),
    size,
  );
}

"use client";

import Link from "next/link";
import { useMarket } from "@/lib/market";
import { useStore, type Index } from "@/lib/store";
import type { Stock } from "@/lib/universe";
import { ManualBuilder, type ManualSeed } from "./manual-builder";
import { BUY_BUTTON, IndexMark } from "./ui";

const TOTAL = 10_000;

/** The source's target weights as percentages that total exactly 100 with cash, ready for the builder's inputs. */
function seedFrom(index: Index): ManualSeed {
  const points = index.positions.map((p) => Math.round(p.target * TOTAL));
  let cash = TOTAL - points.reduce((sum, value) => sum + value, 0);
  if (cash < 0) {
    points[points.indexOf(Math.max(...points))] += cash;
    cash = 0;
  }
  return {
    rows: index.positions.map((p, i) => ({ symbol: p.symbol, weight: String(points[i] / 100) })),
    cash: String(cash / 100),
    cap: String(Math.round(index.mandate.maxWeight * TOTAL) / 100),
  };
}

/** The manual builder, started from another index's full basket. A basket still locked for this reader can't be loaded. */
export function RemixBuilder({ stocks, id }: { stocks: Stock[]; id: string }) {
  const source = useStore((s) => s.indexes.find((index) => index.id === id));
  const { stats } = useMarket(stocks);

  if (!source || source.locked) return (
    <div className="max-w-md rounded-2xl border border-line bg-panel p-5">
      <h2 className="text-lg font-semibold">{source ? `Unlock ${source.name} to remix it` : "That index isn’t available"}</h2>
      <p className="mt-2 text-sm text-ink-2">
        {source ? "A remix starts from the full basket. Unlock it on the index page, then come back here."
          : "It may have been renamed or removed. Pick another index to remix."}
      </p>
      <Link href={source ? `/i/${source.id}#trade` : "/explore"} className={`${BUY_BUTTON} mt-4 grid place-items-center`}>
        {source ? "Go to the index" : "Browse Markets"}
      </Link>
    </div>
  );

  return (
    <>
      <div className="mb-6 flex items-center gap-3">
        <IndexMark weights={stats(source).weights} hue={source.hue} size={40} />
        <div className="min-w-0">
          <p className="truncate text-[17px] font-semibold">Remixing {source.name}</p>
          <p className="text-[13px] text-ink-3">
            {source.positions.length} holdings from @{source.creator} loaded. Add, drop or reweight, then publish it as yours.
          </p>
        </div>
      </div>
      <ManualBuilder key={source.id} stocks={stocks} remix={{ source: { id: source.id, name: source.name, creator: source.creator }, seed: seedFrom(source) }} />
    </>
  );
}

import { buildBasket, parsePrefs } from "./engine";
import { draftIndex, pricesFrom, type Index } from "./index-model";
import snapshot from "./stocks.snapshot.json";
import type { Stock } from "./universe";

/**
 * Stockmix's sample indexes. Server-only by convention: their prompts plus the public basket engine would
 * reproduce their gated baskets, so nothing imported by a client component may import this module.
 */
const SEEDS = [
  { name: "Robots at Work", hue: 152, prompt: "Robotics, no crypto, max 25% per company, keep 5% in cash" },
  { name: "Compute Stack", hue: 262, prompt: "AI and chips, max 20% per company" },
  { name: "Quiet Giants", hue: 212, prompt: "Big tech, no social media, max 20% per company, 10% cash" },
  { name: "Chip Makers", hue: 28, prompt: "Chips, max 35% per company, 5% cash" },
  { name: "Launch and Automation", hue: 330, prompt: "Space and robotics, max 20% per company, keep 10% in cash" },
  { name: "Broad Tech", hue: 190, prompt: "Big tech and robotics, max 15% per company" },
];

export function seedIndexes(): Index[] {
  const stocks = snapshot as Stock[];
  const prices = pricesFrom(stocks, {});
  return SEEDS.map(({ prompt, ...seed }) => {
    const prefs = parsePrefs(prompt, stocks);
    return { ...draftIndex({
      ...seed,
      creator: "mandate",
      createdAt: Date.UTC(2026, 8, 1),
      prompt,
      themes: prefs.themes,
      basket: buildBasket(prefs, stocks),
      mandate: {
        maxWeight: prefs.maxWeight,
        cashFloor: prefs.cash,
        tolerance: 0.01,
        autoTrim: true,
        maxAutoTrade: 0.1,
        feeBps: 0,
      },
      prices,
    }), sample: true };
  });
}

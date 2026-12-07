import { describe, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.MANDATE_DEMO_DB = ":memory:"; });
import { getAccount, publication, publishIndex, readDesk, renameAccount, signIn } from "./desk-db";
import snapshot from "./stocks.snapshot.json";
import type { Stock } from "./universe";

const stocks = snapshot as Stock[];
const account = (handle: string) => getAccount(signIn({ email: `${handle}@example.com`, password: "password123", handle }))!;

describe("renaming an account", () => {
  it("changes the username and the creator name on its indexes", () => {
    const user = account("oldname");
    const index = publishIndex(user, publication.parse({
      name: "Rename Basket", prompt: "Robotics", themes: ["robotics"],
      basket: { cash: 0.5, flags: [], holdings: [{ symbol: "NVDA", weight: 0.25, why: "x", shapedBy: "Cap" }, { symbol: "TSLA", weight: 0.25, why: "x", shapedBy: "Cap" }] },
      mandate: { maxWeight: 0.25, cashFloor: 0.05, autoTrim: true, maxAutoTrade: 0.1, feeBps: 0 },
    }), stocks);
    renameAccount(user, "newname");
    const renamed = getAccount(signIn({ email: "oldname@example.com", password: "password123" }))!;
    expect(renamed.handle).toBe("newname");
    expect(readDesk(renamed, stocks).indexes.find((i) => i.id === index.id)?.creator).toBe("newname");
  });

  it("refuses a taken or reserved username", () => {
    const first = account("taken_one");
    account("taken_two");
    expect(() => renameAccount(first, "taken_two")).toThrow("taken");
    expect(() => renameAccount(first, "mandate")).toThrow();
    expect(() => renameAccount(first, "member_abc")).toThrow();
  });
});

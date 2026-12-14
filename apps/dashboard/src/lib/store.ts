"use client";

import { create } from "zustand";
import { ServerError } from "./server-error";
import type { Desk, Index, Order } from "./index-model";

export { LAUNCH_PRICE, pricesFrom } from "./index-model";
export type { Index } from "./index-model";

type Action = Record<string, unknown> & { action: string };
type State = Desk & {
  ready: boolean;
  error: string;
  refresh: () => Promise<void>;
  /** Takes an account state another endpoint returned, in place of any refresh still on its way. */
  apply: (desk: Desk) => void;
  transact: <T extends object = { order?: Order; index?: Index }>(action: Action) => Promise<T>;
};

let revision = 0;
/** Cleared on every update, so one account's wallet never shows through to the next. */
const NO_WALLET = { balancesUnknown: false, payFrom: undefined, cash: undefined };

export const useStore = create<State>((set, get) => ({
  account: null, usdc: 0, held: {}, orders: [], creator: [], indexes: [], wallets: [], following: [], feedUnseen: 0, restricted: false, ready: false, error: "",
  apply(desk) {
    revision++;
    set({ ...NO_WALLET, ...desk, ready: true, error: "" });
  },
  async refresh() {
    const requestRevision = ++revision;
    try {
      const response = await fetch("/api/desk", { cache: "no-store" });
      if (!response.ok) throw new Error("Couldn’t load your account. Refresh to try again.");
      const desk = await response.json() as Desk;
      if (requestRevision === revision) set({ ...NO_WALLET, ...desk, ready: true, error: "" });
    } catch (error) {
      if (requestRevision === revision) set({ ready: true, error: error instanceof Error ? error.message : "Couldn’t load Stockmix. Refresh to try again." });
    }
  },
  async transact<T extends object = { order?: Order; index?: Index }>(action: Action) {
    const response = await fetch("/api/desk", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action),
    });
    const payload = await response.json();
    if (!response.ok) {
      if (response.status === 401 || response.status === 409) await get().refresh();
      throw new ServerError(payload.error ?? "That action couldn’t be completed.", response.status);
    }
    if (payload.desk) {
      get().apply(payload.desk as Desk);
    }
    return payload as T;
  },
}));

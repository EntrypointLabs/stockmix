"use client";

import { useState } from "react";
import { LIVE } from "@/lib/network";
import { useStore } from "@/lib/store";

const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

/**
 * The wallets linked to this account. A link only records "this Stockmix account controls this address", which
 * lets vault shares held there unlock gated baskets and lets you publish on-chain from it. Unlinking removes that
 * record: nothing on-chain changes, the wallet keeps its shares and tokens, and baskets already unlocked stay
 * unlocked. It frees the wallet to be linked to another account (a wallet belongs to one account at a time).
 */
export function LinkedWallets() {
  const wallets = useStore((s) => s.wallets);
  const transact = useStore((s) => s.transact);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!wallets.length) return null;

  async function unlink(address: string) {
    setBusy(true);
    setError("");
    try {
      await transact({ action: "wallet-unlink", address });
      setConfirming(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t unlink that wallet.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-wallets" aria-label="Linked wallets">
      <h2>Linked wallets</h2>
      <ul>
        {wallets.map((address) => (
          <li key={address}>
            <div className="auth-wallet-row">
              <span className="num" title={address}>{short(address)}</span>
              {confirming !== address && (
                <button type="button" className="auth-text-button" disabled={busy}
                  onClick={() => { setConfirming(address); setError(""); }}>Unlink</button>
              )}
            </div>
            {confirming === address && (
              <div className="auth-wallet-confirm">
                <p>
                  {LIVE ? "Your stocks and USDC stay in the wallet, and baskets you’ve already unlocked stay unlocked. You can’t trade from it or be paid creator fees to it until you link it again."
                    : "Your shares and tokens stay in the wallet, and baskets you’ve already unlocked stay unlocked. If you published a vault from this wallet, buyers can’t use it to unlock your basket until you link it again."}
                </p>
                <div>
                  <button type="button" className="auth-text-button danger" disabled={busy} onClick={() => void unlink(address)}>
                    {busy ? "Unlinking…" : "Unlink wallet"}
                  </button>
                  <button type="button" className="auth-text-button" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  );
}

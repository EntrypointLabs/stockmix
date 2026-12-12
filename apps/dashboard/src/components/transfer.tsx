"use client";

import { FundWallet } from "./fund-wallet";

/** Transfer, after Coinbase's: balance and the one funding action on the left, the receive QR and address on the right. Sending out comes later. */
export function Transfer() {
  return (
    <div className="px-4 py-6 sm:px-5 sm:py-8">
      <section className="mx-auto w-full min-w-0 max-w-[920px] overflow-hidden rounded-2xl border border-line" aria-labelledby="deposit-title">
        <header className="border-b border-line px-5 py-5 sm:px-6">
          <h1 id="deposit-title" className="text-[20px] font-semibold">Deposit</h1>
          <p className="mt-1 text-[14px] text-ink-3">Add USDC to your Stockmix wallet to buy indexes.</p>
        </header>
        <FundWallet next="/transfer" />
      </section>
    </div>
  );
}

"use client";

import { FundWallet } from "./fund-wallet";

/** Transfer, after Coinbase's: one panel to deposit USDC into your Stockmix wallet. Sending out comes later. */
export function Transfer() {
  return (
    <div className="flex justify-center px-4 py-6 sm:px-5 sm:py-8">
      <section className="w-full min-w-0 max-w-[460px] rounded-2xl border border-line p-5 sm:p-6" aria-labelledby="deposit-title">
        <h1 id="deposit-title" className="text-[20px] font-semibold">Deposit</h1>
        <p className="mt-1 text-[14px] text-ink-3">Add USDC to your Stockmix wallet to buy indexes.</p>
        <div className="mt-6"><FundWallet next="/transfer" /></div>
      </section>
    </div>
  );
}

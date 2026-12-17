import { USDC_MINT } from "./config";

const BASE = "https://api.jup.ag/swap/v2";
const headers = (): Record<string, string> => process.env.JUPITER_API_KEY ? { "x-api-key": process.env.JUPITER_API_KEY } : {};

export type Order = {
  transaction: string | null; requestId: string; outAmount: string;
  errorMessage?: string; error?: string;
};

export async function order(outputMint: string, amount: bigint, taker: string): Promise<Order> {
  const query = new URLSearchParams({ inputMint: USDC_MINT, outputMint, amount: amount.toString(), taker });
  const response = await fetch(`${BASE}/order?${query}`, { headers: headers(), cache: "no-store", signal: AbortSignal.timeout(10_000) });
  const body = await response.json() as Order;
  if (!response.ok) throw new Error(body.error ?? body.errorMessage ?? `Jupiter answered ${response.status}`);
  return body;
}

export async function execute(signedTransaction: string, requestId: string) {
  const response = await fetch(`${BASE}/execute`, {
    method: "POST",
    headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ signedTransaction, requestId }),
    cache: "no-store",
    signal: AbortSignal.timeout(60_000),
  });
  const body = await response.json() as {
    status?: "Success" | "Failed"; signature?: string; error?: string; totalInputAmount?: string; totalOutputAmount?: string;
  };
  if (!response.ok) throw new Error(body.error ?? `Jupiter answered ${response.status}`);
  return body;
}

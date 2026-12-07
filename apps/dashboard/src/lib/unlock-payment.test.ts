import { encodeAbiParameters, encodeEventTopics, erc20Abi, type Address, type Hex, type Log } from "viem";
import { describe, expect, it } from "vitest";
import deployment from "@mandate/contracts/deployments/84532.json";
import { unlockPaymentRecipient, type ReceiptReader } from "./unlock-payment";

const usdc = deployment.usdc as Address;
const payer = "0x1111111111111111111111111111111111111111" as Address;
const creator = "0x2222222222222222222222222222222222222222" as Address;
const stranger = "0x3333333333333333333333333333333333333333" as Address;
const hash = `0x${"ab".repeat(32)}` as Hex;

function transfer(from: Address, to: Address, units: number, token: Address = usdc) {
  return {
    address: token, topics: encodeEventTopics({ abi: erc20Abi, eventName: "Transfer", args: { from, to } }),
    data: encodeAbiParameters([{ type: "uint256" }], [BigInt(units)]),
    blockHash: hash, blockNumber: BigInt(1), logIndex: 0, transactionHash: hash, transactionIndex: 0, removed: false,
  } as unknown as Log;
}

const chain = (logs: Log[], status: "success" | "reverted" = "success"): ReceiptReader => ({
  getTransactionReceipt: async () => ({ status, logs }),
});
const check = (reader: ReceiptReader) => unlockPaymentRecipient({ hash, payers: [payer], payees: [creator], cents: 500 }, reader);

describe("verifying an unlock payment", () => {
  it("accepts the full fee sent from a linked wallet to the payee", async () => {
    expect(await check(chain([transfer(payer, creator, 5_000_000)]))).toBe(creator);
  });

  it("refuses a short payment, a stranger's payment and a payment to someone else", async () => {
    expect(await check(chain([transfer(payer, creator, 4_999_999)]))).toBeNull();
    expect(await check(chain([transfer(stranger, creator, 5_000_000)]))).toBeNull();
    expect(await check(chain([transfer(payer, stranger, 5_000_000)]))).toBeNull();
  });

  it("refuses a transfer of another token, a reverted transaction and one that isn't mined", async () => {
    expect(await check(chain([transfer(payer, creator, 5_000_000, stranger)]))).toBeNull();
    expect(await check(chain([transfer(payer, creator, 5_000_000)], "reverted"))).toBeNull();
    expect(await check({ getTransactionReceipt: async () => { throw new Error("not found"); } })).toBeNull();
  });
});

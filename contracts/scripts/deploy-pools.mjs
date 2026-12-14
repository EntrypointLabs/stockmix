// Adds the Uniswap hook to the deployment already on Base Sepolia, opens a pool for each vault listed there, and
// writes the hook's address to contracts/deployments/84532.json, which switches Uniswap on in the web app.
//
//   PRIVATE_KEY=0x... [BASE_SEPOLIA_RPC_URL=https://sepolia.base.org] node contracts/scripts/deploy-pools.mjs
//
// Any key with a little Base Sepolia ETH works: the hook has no owner, and anyone may open a pool. Running it again
// is safe: it skips whatever is already done.
import { readFileSync } from "node:fs";
import { concat, createPublicClient, createWalletClient, encodeDeployData, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { readDeployment, recordContract } from "./deployment-file.mjs";
import { CREATE2_DEPLOYER, findHookAddress } from "./pools-core.mjs";

/** Uniswap v4 on Base Sepolia, from https://docs.uniswap.org/contracts/v4/deployments */
const POOL_MANAGER = "0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408";

const key = process.env.PRIVATE_KEY;
if (!key) throw new Error("Set PRIVATE_KEY to a funded Base Sepolia key.");
const deployment = readDeployment();
const transport = http(process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org");
const client = createPublicClient({ chain: baseSepolia, transport });
const wallet = createWalletClient({ account: privateKeyToAccount(key), chain: baseSepolia, transport });
const { abi, bytecode } = JSON.parse(readFileSync(new URL("../out/MandatePools.json", import.meta.url), "utf8"));

async function confirm(hash) {
  const { status } = await client.waitForTransactionReceipt({ hash });
  if (status !== "success") throw new Error(`The transaction failed: ${hash}`);
}

const initCode = encodeDeployData({ abi, bytecode, args: [POOL_MANAGER, deployment.factory] });
const { salt, address } = findHookAddress(initCode);
if (!await client.getCode({ address })) {
  await confirm(await wallet.sendTransaction({ to: CREATE2_DEPLOYER, data: concat([salt, initCode]) }));
}
console.log(`MandatePools ${address}`);
recordContract("pools", address);

for (const [indexId, vault] of Object.entries(deployment.vaults ?? {})) {
  const open = await client.readContract({ address, abi, functionName: "isOpen", args: [vault] });
  if (!open) await confirm(await wallet.writeContract({ address, abi, functionName: "open", args: [indexId] }));
  console.log(`Uniswap pool open for ${indexId}`);
}
console.log("Wrote contracts/deployments/84532.json");

// Adds the gift card contract to the deployment already on Base Sepolia, and writes its address to
// contracts/deployments/84532.json, which switches on-chain cards on in the web app. Nothing else is redeployed.
//
//   PRIVATE_KEY=0x... [BASE_SEPOLIA_RPC_URL=https://sepolia.base.org] node contracts/scripts/deploy-cards.mjs
//
// Any key with a little Base Sepolia ETH works: the contract has no owner.
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { readDeployment, recordContract } from "./deployment-file.mjs";

const key = process.env.PRIVATE_KEY;
if (!key) throw new Error("Set PRIVATE_KEY to a funded Base Sepolia key.");
const deployment = readDeployment();

const transport = http(process.env.BASE_SEPOLIA_RPC_URL ?? "https://sepolia.base.org");
const client = createPublicClient({ chain: baseSepolia, transport });
const wallet = createWalletClient({ account: privateKeyToAccount(key), chain: baseSepolia, transport });
const { abi, bytecode } = JSON.parse(readFileSync(new URL("../out/MandateCards.json", import.meta.url), "utf8"));

const hash = await wallet.deployContract({ abi, bytecode, args: [deployment.factory] });
const { contractAddress: cards, status } = await client.waitForTransactionReceipt({ hash });
if (status !== "success" || !cards) throw new Error(`The deployment failed: ${hash}`);

recordContract("cards", cards);
console.log(`MandateCards ${cards}\nWrote contracts/deployments/84532.json`);

// Reads and extends contracts/deployments/84532.json, for scripts that add a contract to the live deployment.
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../deployments/84532.json", import.meta.url);

export function readDeployment() {
  const deployment = JSON.parse(readFileSync(file, "utf8"));
  if (!deployment.factory) throw new Error("Deploy the factory first: node contracts/scripts/deploy.mjs");
  return deployment;
}

/** Saves one contract's address, listed with the other contracts ahead of `publisher`. */
export function recordContract(name, address) {
  const entries = Object.entries(readDeployment()).filter(([key]) => key !== name);
  const at = entries.findIndex(([key]) => key === "publisher");
  entries.splice(at < 0 ? entries.length : at, 0, [name, address]);
  writeFileSync(file, `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`);
}

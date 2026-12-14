// The testnet deployment, written against a minimal interface so the same steps run on Base Sepolia (deploy.mjs)
// and in the in-process test chain (contracts/test/deploy.test.ts).
//
//   chain.deploy(name, args) -> { address }
//   chain.send(contract, functionName, args)
//   chain.read(contract, functionName, args) -> result
//   chain.account                       the address sending transactions (becomes the sample vault's creator)
//   chain.signDigest(hash) -> signature  signed with the publisher key, which the factory trusts for permits
import { parseUnits } from "viem";

/** The sample's permit never expires: it is used once, in this script. */
const FOREVER = 2n ** 64n;

/**
 * `universe`: every stock an index may hold, [{ symbol, price }]. `sample`: the vault to publish first.
 * `publisher`: the address whose signatures the factory accepts as publish permits (Stockmix's server key).
 */
export async function deployAll(chain, sample, universe, publisher) {
  const usdc = await chain.deploy("MockUSDC", []);
  const oracle = await chain.deploy("MockOracle", []);
  const swap = await chain.deploy("MockSwap", [usdc.address, oracle.address]);
  await chain.send(usdc, "setMinter", [swap.address, true]);

  const stocks = {};
  for (const { symbol } of universe) {
    const token = await chain.deploy("MockToken", [`${symbol} (Stockmix test stock)`, `${symbol}t`, 18]);
    await chain.send(token, "setMinter", [swap.address, true]);
    stocks[symbol] = token.address;
  }
  await chain.send(oracle, "setPrices", [
    universe.map(({ symbol }) => stocks[symbol]), universe.map(({ price }) => parseUnits(String(price), 18)),
  ]);

  const factory = await chain.deploy("MandateFactory", [usdc.address, oracle.address, swap.address, publisher]);
  const digest = await chain.read(factory, "publishDigest", [sample.id, chain.account, FOREVER]);
  await chain.send(factory, "create", [
    sample.id, `Stockmix: ${sample.name}`, sample.symbol,
    sample.holdings.map((h) => stocks[h.symbol]), sample.holdings.map((h) => h.targetBps), sample.rules,
    { deadline: FOREVER, signature: await chain.signDigest(digest) },
  ]);

  const cards = await chain.deploy("MandateCards", [factory.address]);
  return { usdc: usdc.address, oracle: oracle.address, swap: swap.address, factory: factory.address, cards: cards.address, publisher, stocks };
}

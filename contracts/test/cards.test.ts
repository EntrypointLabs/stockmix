import { beforeEach, describe, expect, it } from "vitest";
import { keccak256, parseUnits, toHex, zeroAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import sample from "../deploy/robots-at-work.json";
import universe from "../deploy/universe.json";
import { deployAll } from "../scripts/deploy-core.mjs";
import { Chain, Reverted, account, artifact, deployAdapter, permitFor, type Contract } from "./evm";

const sender = account("sender");
const friend = account("friend");
const thief = account("thief");
const relayer = account("relayer");
const key = (label: string) => privateKeyToAccount(keccak256(toHex(label)));
const guard = key("guard");
const usd = (n: number) => parseUnits(String(n), 6);

let chain: Chain;
let usdc: Contract, factory: Contract, vault: Contract, cards: Contract;
let link: PrivateKeyAccount;

async function expectRevert(promise: Promise<unknown>, reason: string) {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error, `expected revert ${reason}`).toBeInstanceOf(Reverted);
  expect((error as Reverted).reason).toBe(reason);
}

const balance = (token: Contract, who: Address) => token.read("balanceOf", [who]) as Promise<bigint>;
const card = async (of = link.address) => ((await cards.read("cardOf", [of])) as [{ status: number; shares: bigint; paid: bigint; recipient: Address }])[0];

async function create(options: Record<string, unknown> = {}, from = sender, amount = 25) {
  await usdc.send("faucet", [usd(amount)], from);
  await usdc.send("approve", [cards.address, usd(amount)], from);
  return cards.send("create", [{
    indexId: sample.id, usdcIn: usd(amount), minShares: 0n, link: link.address, onlyFor: zeroAddress, guard: zeroAddress,
    design: 0, details: [], ...options,
  }], from) as Promise<bigint>;
}

async function sign(signer: PrivateKeyAccount, recipient: Address, of = link.address) {
  return signer.sign({ hash: await cards.read("claimDigest", [of, recipient]) as Hex });
}

async function claim(recipient: Address, from = recipient, signature?: Hex, guardSignature: Hex = "0x") {
  return cards.send("claim", [link.address, recipient, signature ?? await sign(link, recipient), guardSignature], from);
}

beforeEach(async () => {
  chain = await Chain.create();
  const out = await deployAll(deployAdapter(chain), sample, universe, key("publisher").address) as unknown as { usdc: Address; factory: Address; cards: Address };
  usdc = chain.at("MockUSDC", out.usdc);
  factory = chain.at("MandateFactory", out.factory);
  vault = chain.at("MandateVault", await factory.read("vaultOf", [keccak256(toHex(sample.id))]) as Address);
  cards = chain.at("MandateCards", out.cards);
  link = key("link");
});

describe("making a card", () => {
  it("holds real index shares and keeps no USDC", async () => {
    const shares = await create();
    expect(shares).toBeGreaterThan(0n);
    expect(await balance(vault, cards.address)).toBe(shares);
    expect(await balance(usdc, cards.address)).toBe(0n);
    expect(await balance(usdc, sender)).toBe(0n);
    expect(await usdc.read("allowance", [cards.address, vault.address])).toBe(0n);
    expect(await card()).toMatchObject({ status: 1, shares, paid: usd(25) });
  });

  it("refuses an index the factory never published, a used link and a bad card", async () => {
    await expectRevert(create({ indexId: "made-up" }), "UnknownIndex");
    await expectRevert(create({ design: 6 }), "InvalidCard");
    await expectRevert(create({ link: zeroAddress }), "InvalidCard");
    await expectRevert(create({ guard: link.address }), "InvalidCard");
    const detail = { name: "Seat", value: "12A" };
    await expectRevert(create({ details: Array(5).fill(detail) }), "InvalidCard");
    await expectRevert(create({ details: [{ name: "", value: "x" }] }), "InvalidCard");
    await expectRevert(create({ details: [{ name: "x", value: "y".repeat(121) }] }), "InvalidCard");
    await create();
    await expectRevert(create(), "LinkUsed");
  });

  it("honours the sender's minimum shares", async () => {
    await expectRevert(create({ minShares: parseUnits("1000", 18) }), "TooFewShares");
  });
});

describe("claiming with only the link", () => {
  it("sends every share and the keepsake to the recipient, with someone else paying the gas", async () => {
    const shares = await create();
    await claim(friend, relayer);
    expect(await balance(vault, friend)).toBe(shares);
    expect(await balance(vault, cards.address)).toBe(0n);
    expect(await cards.read("ownerOf", [BigInt(link.address)])).toBe(friend);
    expect(await card()).toMatchObject({ status: 2, recipient: friend });
  });

  it("gives shares that redeem straight away for the stocks inside", async () => {
    const shares = await create();
    await claim(friend, relayer);
    const [amounts] = await vault.send("redeem", [shares], friend) as [bigint[]];
    expect(amounts.every((amount) => amount > 0n)).toBe(true);
  });

  it("can't be redirected by someone who sees the claim in the mempool", async () => {
    await create();
    await expectRevert(claim(thief, thief, await sign(link, friend)), "InvalidClaim");
    await expectRevert(claim(thief, thief, "0x"), "InvalidClaim");
    await expectRevert(claim(thief, thief, await sign(key("other"), thief)), "InvalidClaim");
  });

  it("pays out once", async () => {
    await create();
    await claim(friend);
    await expectRevert(claim(friend), "NotReady");
    await expectRevert(cards.send("takeBack", [link.address], sender), "NotReady");
    await expectRevert(create(), "LinkUsed");
  });

  it("doesn't accept a signature made for another cards contract", async () => {
    await create();
    const other = await chain.deploy("MandateCards", [factory.address]);
    const signature = await link.sign({ hash: await other.read("claimDigest", [link.address, friend]) as Hex });
    await expectRevert(claim(friend, friend, signature), "InvalidClaim");
  });

  it("keeps each card's shares apart", async () => {
    const first = await create();
    const firstLink = link;
    link = key("second link");
    const second = await create({}, thief, 100);
    await claim(thief);
    expect(await balance(vault, thief)).toBe(second);
    expect(await balance(vault, cards.address)).toBe(first);
    link = firstLink;
    await claim(friend);
    expect(await balance(vault, friend)).toBe(first);
  });
});

describe("a card for one wallet", () => {
  beforeEach(async () => { await create({ onlyFor: friend }); });

  it("is useless to whoever finds the link", async () => {
    await expectRevert(claim(thief), "NotForYou");
  });

  it("goes to that wallet whoever submits it", async () => {
    await claim(friend, relayer);
    expect(await balance(vault, friend)).toBe((await card()).shares);
  });

  it("can be claimed by that wallet without the link", async () => {
    await claim(friend, friend, "0x");
    expect((await card()).status).toBe(2);
  });

  it("can't be pushed to it by a stranger without the link", async () => {
    await expectRevert(claim(friend, thief, "0x"), "InvalidClaim");
  });
});

describe("a card with a guard", () => {
  beforeEach(async () => { await create({ guard: guard.address }); });

  it("needs both the link and the guard", async () => {
    await expectRevert(claim(thief), "InvalidClaim");
    await expectRevert(claim(thief, thief, "0x", await sign(guard, thief)), "InvalidClaim");
    await expectRevert(claim(thief, thief, await sign(guard, thief), await sign(guard, thief)), "InvalidClaim");
    await expectRevert(claim(thief, thief, await sign(link, thief), await sign(guard, friend)), "InvalidClaim");
    await claim(friend, relayer, undefined, await sign(guard, friend));
    expect(await balance(vault, friend)).toBeGreaterThan(0n);
  });

  it("can still be taken back without the guard", async () => {
    await cards.send("takeBack", [link.address], sender);
    expect(await balance(vault, sender)).toBe((await card()).shares);
  });
});

describe("taking a card back", () => {
  it("returns every share to the sender and ends the link", async () => {
    const shares = await create();
    await expectRevert(cards.send("takeBack", [link.address], thief), "NotSender");
    await cards.send("takeBack", [link.address], sender);
    expect(await balance(vault, sender)).toBe(shares);
    await expectRevert(claim(friend), "NotReady");
    await expectRevert(cards.send("takeBack", [link.address], sender), "NotReady");
    await expectRevert(create(), "LinkUsed");
  });
});

describe("the keepsake", () => {
  const decode = (uri: string) => Buffer.from(uri.split(",")[1], "base64").toString();

  it("is valid JSON whatever the sender typed, and keeps their text out of the image", async () => {
    const nasty = `"},{"trait_type":"Index","value":"<script>\n\\`;
    await create({ design: 2, details: [{ name: "Occasion", value: "Graduation 🎓" }, { name: nasty, value: nasty }] });
    await claim(friend);
    const metadata = JSON.parse(decode(await cards.read("tokenURI", [BigInt(link.address)]) as string));
    expect(metadata.attributes).toEqual([
      { trait_type: "Index", value: await vault.read("name") },
      { trait_type: "Occasion", value: "Graduation 🎓" },
      { trait_type: nasty, value: nasty },
    ]);
    const svg = decode(metadata.image);
    expect(svg).toContain('fill="#ffbe2e"');
    expect(svg).not.toContain("script");
    expect(svg.match(/<rect/g)).toHaveLength(2 + sample.holdings.length);
  });

  it("doesn't exist until the card is claimed", async () => {
    await create();
    await expectRevert(cards.read("tokenURI", [BigInt(link.address)]), "ERC721NonexistentToken");
  });
});

describe("what Stockmix can do", () => {
  it("has no owner or admin function that could reach a card's shares", () => {
    const writes = artifact("MandateCards").abi
      .flatMap((item) => item.type === "function" && item.stateMutability !== "view" && item.stateMutability !== "pure" ? [item.name] : []);
    expect([...new Set(writes)].sort()).toEqual(["approve", "claim", "create", "safeTransferFrom", "setApprovalForAll", "takeBack", "transferFrom"]);
  });

  it("works for an index whose creator charges a fee", async () => {
    const id = "fee-index";
    const creator = account("creator");
    const tokens = await vault.read("tokens") as Address[];
    await factory.send("create", [id, "Fee index", "FEE", [tokens[0]], [2500], { ...sample.rules, feeBps: 500 }, await permitFor(factory, id, creator, undefined, key("publisher"))], creator);
    const feeVault = chain.at("MandateVault", await factory.read("vaultOf", [keccak256(toHex(id))]) as Address);
    const shares = await create({ indexId: id }, sender, 100);
    const fee = await balance(feeVault, creator);
    expect(shares - fee * 19n).toBeLessThan(20n);
    await claim(friend);
    expect(await balance(feeVault, friend)).toBe(shares);
  });
});

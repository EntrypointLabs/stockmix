import { exportSPKI, generateKeyPair, SignJWT } from "jose";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.MANDATE_DEMO_DB = ":memory:"; });

import { readIdentity } from "./card-reader";
import { getAccount, signIn, signInWithPrivy } from "./desk-db";

const APP = "app-id";
const SUBJECT = "did:privy:ada";
const WALLET = "0xAbCd000000000000000000000000000000000001";
let keys: Awaited<ReturnType<typeof generateKeyPair>>;

const token = (subject = SUBJECT, signer = keys.privateKey) => new SignJWT({
  linked_accounts: JSON.stringify([
    { type: "email", address: "Ada@Example.com", lv: 1 }, { type: "google_oauth", email: "ada@work.example", subject: "1" },
    { type: "wallet", address: WALLET, chain_type: "ethereum" }, { type: "wallet", address: "So1ana", chain_type: "solana" },
    { type: "twitter_oauth", email: "not-verified@example.com" },
  ]),
}).setProtectedHeader({ alg: "ES256" }).setSubject(subject).setIssuer("privy.io").setAudience(APP).setIssuedAt().setExpirationTime("1h").sign(signer);

beforeAll(async () => { keys = await generateKeyPair("ES256", { extractable: true }); });
beforeEach(() => { vi.unstubAllEnvs(); });

describe("who a reader has proved to be", () => {
  it("takes emails and wallets from Privy's signed token, for the same Privy user only", async () => {
    vi.stubEnv("PRIVY_APP_ID", APP);
    vi.stubEnv("PRIVY_VERIFICATION_KEY", await exportSPKI(keys.publicKey));
    const user = getAccount(signInWithPrivy(APP, SUBJECT))!;
    const nobody = { emails: [], wallets: [] };
    expect(await readIdentity(user, await token())).toMatchObject({ emails: ["ada@example.com", "ada@work.example"], wallets: [WALLET.toLowerCase()] });
    expect(await readIdentity(user, await token("did:privy:mallory"))).toEqual(nobody);
    expect(await readIdentity(user, await token(SUBJECT, (await generateKeyPair("ES256")).privateKey))).toEqual(nobody);
    expect(await readIdentity(user)).toEqual(nobody);
    expect(await readIdentity(null, await token())).toEqual(nobody);
  });

  it("doesn't trust a password account's email where Privy is set up", async () => {
    const user = getAccount(signIn({ email: "victim@example.com", password: "password123", handle: "mallory" }))!;
    expect((await readIdentity(user)).emails).toEqual(["victim@example.com"]);
    vi.stubEnv("PRIVY_APP_ID", APP);
    expect((await readIdentity(user)).emails).toEqual([]);
  });
});

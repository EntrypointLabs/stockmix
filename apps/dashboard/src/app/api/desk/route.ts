import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@mandate/config";
import { z } from "zod";
import { DeskError, gasDripAllowed, recordGasDrip, endSession, grantVaultAccess, indexPublishers, indexSettings, linkedWallets, linkWallet, saveWalletChallenge, unlinkWallet, walletAddress, walletChallengeFor, placeOrder, publication, publishIndex, readDesk, renameAccount, saveProfile, SESSION_AGE, signIn, signInWithPrivy, simulateIndex, tradeOrder, updateIndexSettings, hasUnlock, recordUnlock, saveUnlockQuote, unlockQuotes } from "@/lib/desk-db";
import { cardCode, newCard } from "@/lib/cards";
import { relayClaim } from "@/lib/card-chain";
import { readIdentity, syncChainCard } from "@/lib/card-reader";
import { claimCard, createCard, listCards, readCard, requireClaimable, saveChainCard, storedCard, takeBackCard, unconfirmedCards } from "@/lib/cards-db";
import { sessionAccount } from "@/lib/desk-session";
import { syncedRead, syncedWrite } from "@/lib/desk-sync";
import { demoAccountsAllowed, PRIVY_IDENTITY_COOKIE, privySettings, verifyPrivyToken } from "@/lib/privy-server";
import { handleSchema, noteSchema } from "@/lib/social";
import { markFeedSeen, recordCopy, removePost, setFollow, sharePost } from "@/lib/social-db";
import { getStocks } from "@/lib/stocks";
import { LIVE } from "@/lib/network";
import { liveDesk, requireTradable, withBalances } from "@/lib/live";
import { isSameOrigin, restrictedRegion } from "@/lib/same-origin";
import type { Desk } from "@/lib/index-model";
import type { Stock } from "@/lib/universe";
import { dripGas } from "@/lib/gas";
import { signPublishPermit } from "@/lib/publish-permit";
import { REMIX_UNLOCK_CENTS } from "@/lib/remix";
import { MANDATE_PAYEE, unlockPaymentRecipient } from "@/lib/unlock-payment";
import { checkVaultShares, SAMPLE_PUBLISHER, verifyWalletSignature, WALLET_CHALLENGE_MS, walletChallenge } from "@/lib/vault-access";

const SESSION = SESSION_COOKIE;
const indexes = z.string().min(1).max(120);
const credentials = z.object({
  email: z.email().trim().toLowerCase().max(254),
  password: z.string().min(8).max(128),
  handle: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,20}$/).optional(),
});
const actionSchema = z.discriminatedUnion("action", [
  credentials.extend({ action: z.literal("login") }),
  credentials.extend({ action: z.literal("register"), handle: credentials.shape.handle.unwrap() }),
  z.object({ action: z.literal("logout") }),
  z.object({ action: z.literal("privy-login"), token: z.string().min(1).max(12000) }),
  z.object({ action: z.literal("publish"), index: publication }),
  z.object({ action: z.literal("trade"), order: tradeOrder }),
  z.object({ action: z.literal("unlock-quote"), indexId: indexes }),
  z.object({ action: z.literal("unlock"), indexId: indexes, hash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) }),
  z.object({ action: z.literal("move"), indexId: indexes, symbol: z.string().max(15), factor: z.union([z.literal(1.15), z.literal(1.6), z.literal(0.8)]) }),
  z.object({ action: z.literal("reset"), indexId: indexes }),
  z.object({ action: z.literal("approve"), indexId: indexes }),
  z.object({ action: z.literal("settings"), indexId: indexes, change: indexSettings }),
  z.object({ action: z.literal("wallet-challenge"), address: walletAddress }),
  z.object({ action: z.literal("wallet-link"), address: walletAddress, signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(20_000), indexId: indexes.optional() }),
  z.object({ action: z.literal("wallet-unlink"), address: walletAddress }),
  z.object({ action: z.literal("rename"), handle: credentials.shape.handle.unwrap() }),
  z.object({
    action: z.literal("profile"), name: z.string().max(40).optional(), finish: z.boolean().optional(),
    // A square photo resized in the browser to 160px, so it stays small enough to keep with the account.
    avatar: z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/).max(60_000).nullable().optional(),
    handle: credentials.shape.handle.unwrap().optional(),
  }),
  z.object({ action: z.literal("vault-access"), indexId: indexes }),
  z.object({ action: z.literal("vault-permit"), indexId: indexes, address: walletAddress }),
  z.object({ action: z.literal("gas"), address: walletAddress }),
  z.object({ action: z.literal("cards") }),
  z.object({ action: z.literal("card-create"), card: newCard }),
  z.object({ action: z.literal("card-claim"), code: cardCode,
    onchain: z.object({ recipient: walletAddress, signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/) }).optional() }),
  z.object({ action: z.literal("card-sync"), code: cardCode }),
  z.object({ action: z.literal("card-take-back"), code: cardCode }),
  z.object({ action: z.literal("follow"), handle: handleSchema, follow: z.boolean() }),
  z.object({ action: z.literal("feed-seen"), at: z.number().int().positive() }),
  z.object({ action: z.literal("post"), orderId: z.uuid(), note: noteSchema }),
  z.object({ action: z.literal("post-remove"), id: z.uuid() }),
]);

const json = (value: unknown, status = 200) => NextResponse.json(value, {
  status, headers: { "Cache-Control": "private, no-store" },
});

/** What needs test balances or one of our contracts, neither of which exist when the app trades real stocks. */
const TEST_ONLY = new Set(["trade", "move", "reset", "gas", "vault-access", "vault-permit", "cards", "card-create", "card-claim", "card-sync", "card-take-back"]);

/** Swaps test balances for what the account's wallets hold on Base. */
async function present<T extends { desk?: Desk }>(result: T, token: string | undefined, stocks: Stock[]): Promise<T> {
  if (!LIVE || !result.desk?.account) return result;
  const user = await syncedRead(() => sessionAccount(token));
  return user ? { ...result, desk: await withBalances(user, result.desk, stocks) } : result;
}

async function sessionResponse(request: NextRequest, token: string) {
  const stocks = await getStocks();
  const response = json(await present({ desk: await syncedRead(() => readDesk(sessionAccount(token), stocks)) }, token, stocks));
  response.cookies.set(SESSION, token, { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: SESSION_AGE });
  return response;
}

export async function GET(request: NextRequest) {
  const stocks = await getStocks();
  const user = LIVE ? await syncedRead(() => sessionAccount(request.cookies.get(SESSION)?.value)) : null;
  const desk = user ? await liveDesk(user, stocks) : await syncedRead(() => readDesk(sessionAccount(request.cookies.get(SESSION)?.value), stocks));
  return json({ ...desk, restricted: restrictedRegion(request) });
}

export async function POST(request: NextRequest) {
  try {
    if (!isSameOrigin(request)) {
      return json({ error: "Open Stockmix directly to continue." }, 403);
    }
    if (!request.headers.get("content-type")?.startsWith("application/json")) {
      return json({ error: "Use a JSON request." }, 415);
    }
    const body = await request.text();
    if (body.length > 48_000) return json({ error: "This request is too large." }, 413);
    const parsed = actionSchema.safeParse(JSON.parse(body));
    if (!parsed.success) return json({ error: "Check the form fields and try again." }, 400);
    const command = parsed.data;
    if (restrictedRegion(request) && ((command.action === "trade" && command.order.side === "buy") || command.action === "vault-permit" ||
      command.action === "card-create" || command.action === "card-claim")) {
      return json({ error: "Buying and publishing indexes isn’t available in your country." }, 451);
    }
    if (LIVE && TEST_ONLY.has(command.action)) return json({ error: "That isn’t available yet." }, 404);
    const oldToken = request.cookies.get(SESSION)?.value;
    const settings = privySettings();
    if (command.action === "privy-login") {
      if (!settings.configured) return json({ error: "Privy sign-in is unavailable on this deployment." }, 503);
      const subject = await verifyPrivyToken(command.token, settings).catch(() => null);
      if (!subject) return json({ error: "Your sign-in could not be verified. Try signing in again." }, 401);
      return sessionResponse(request, await syncedWrite(() => signInWithPrivy(settings.appId, subject, oldToken)));
    }
    if (command.action === "login" || command.action === "register") {
      if (!demoAccountsAllowed()) return json({ error: "Continue with Privy to sign in." }, 403);
      const token = await syncedWrite(() => signIn({ email: command.email, password: command.password,
        handle: command.action === "register" ? command.handle : undefined }, oldToken));
      return sessionResponse(request, token);
    }
    if (command.action === "logout") {
      const stocks = await getStocks();
      const desk = await syncedWrite(() => { endSession(oldToken); return readDesk(null, stocks); });
      const response = json({ desk });
      response.cookies.delete(SESSION);
      return response;
    }

    const stocks = await getStocks();
    if (command.action === "wallet-challenge" || command.action === "wallet-link" || command.action === "vault-access" ||
      command.action === "vault-permit" || command.action === "gas" || command.action === "unlock-quote" || command.action === "unlock") {
      return json(await present(await walletCommand(request, command, oldToken, stocks), oldToken, stocks));
    }
    const reader = command.action.startsWith("card") ? await syncedRead(() => sessionAccount(oldToken)) : null;
    const identity = await readIdentity(reader, request.cookies.get(PRIVY_IDENTITY_COOKIE)?.value);
    if (command.action === "cards") {
      if (!reader) throw new DeskError("Sign in to continue.", 401);
      for (const code of await syncedRead(() => unconfirmedCards(reader))) await syncChainCard(code);
      return json({ cards: await syncedRead(() => listCards(reader, stocks, identity)) });
    }
    if (command.action === "card-sync") {
      await syncChainCard(command.code);
      return json({ card: await syncedRead(() => readCard(command.code, reader, stocks, identity)) });
    }
    if (command.action === "card-claim" && command.onchain) {
      if (!reader) throw new DeskError("Sign in to continue.", 401);
      const { recipient, signature } = command.onchain;
      const row = await syncedRead(() => {
        const stored = storedCard(command.code);
        if (!stored.link || stored.chain_state === "pending") throw new DeskError("This card can’t be claimed this way.", 409);
        requireClaimable(stored, reader, identity);
        if (stored.only_wallet && stored.only_wallet !== recipient) throw new DeskError("This card is for a different wallet.", 403);
        if (![...identity.wallets, ...linkedWallets(reader)].includes(recipient)) throw new DeskError("Link this wallet to your account first.", 409);
        return stored;
      });
      await relayClaim(row, recipient as `0x${string}`, signature as `0x${string}`);
      await syncedWrite(() => saveChainCard(command.code, { state: "claimed", cents: Number(row.cents), recipient }, reader.id));
      return json({ card: await syncedRead(() => readCard(command.code, reader, stocks, identity)) });
    }
    if (LIVE && command.action === "publish") await requireTradable(command.index.basket.holdings.map((holding) => holding.symbol), stocks);
    const result = await syncedWrite(() => {
      const user = sessionAccount(oldToken);
      if (!user) throw new DeskError("Sign in to continue.", 401);
      switch (command.action) {
        case "publish": {
          const index = publishIndex(user, command.index, stocks);
          return { desk: readDesk(user, stocks), index };
        }
        case "trade": {
          const order = placeOrder(user, command.order, stocks);
          if (command.order.copyOf) recordCopy(user, order.id, command.order.copyOf);
          return { desk: readDesk(user, stocks), order };
        }
        case "card-create": {
          const card = createCard(user, command.card, stocks);
          return { desk: readDesk(user, stocks), card };
        }
        case "card-claim": {
          const card = claimCard(user, command.code, stocks, identity);
          return { desk: readDesk(user, stocks), card };
        }
        case "card-take-back": {
          const card = takeBackCard(user, command.code, stocks);
          return { desk: readDesk(user, stocks), card };
        }
        case "follow":
          setFollow(user, command.handle, command.follow);
          break;
        case "feed-seen":
          markFeedSeen(user, command.at);
          break;
        case "post":
          sharePost(user, command.orderId, command.note);
          break;
        case "post-remove":
          removePost(user, command.id);
          break;
        case "move":
          simulateIndex(user, command.indexId, { kind: "move", symbol: command.symbol, factor: command.factor }, stocks);
          break;
        case "approve":
        case "reset":
          simulateIndex(user, command.indexId, { kind: command.action }, stocks);
          break;
        case "settings":
          updateIndexSettings(user, command.indexId, command.change);
          break;
        case "profile":
          if (command.handle) renameAccount(user, command.handle);
          saveProfile(user, { name: command.name, avatar: command.avatar, finish: command.finish });
          return { desk: readDesk(sessionAccount(oldToken) ?? user, stocks) };
        case "rename":
          renameAccount(user, command.handle);
          // Read the account again so the reply carries the new username.
          return { desk: readDesk(sessionAccount(oldToken) ?? user, stocks) };
        case "wallet-unlink":
          unlinkWallet(user, command.address);
          break;
      }
      return { desk: readDesk(user, stocks) };
    });
    return json(await present(result, oldToken, stocks));
  } catch (error) {
    if (error instanceof DeskError) return json({ error: error.message }, error.status);
    if (error instanceof SyntaxError) return json({ error: "Invalid request." }, 400);
    console.error("Stockmix desk request failed", error);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
}

type WalletCommand = Extract<z.infer<typeof actionSchema>, { action: "wallet-challenge" | "wallet-link" | "vault-access" | "vault-permit" | "gas" | "unlock-quote" | "unlock" }>;

/**
 * Linking a wallet and unlocking baskets through vault shares or an unlock payment. Signature checks and chain reads are awaited
 * before the database write, so a slow RPC never holds the write lock; the write then re-checks the challenge.
 */
async function walletCommand(request: NextRequest, command: WalletCommand, token: string | undefined, stocks: Awaited<ReturnType<typeof getStocks>>) {
  const user = await syncedRead(() => sessionAccount(token));
  if (!user) throw new DeskError("Sign in to continue.", 401);
  const now = Date.now();
  if (command.action === "wallet-challenge") {
    const message = walletChallenge({
      address: command.address, handle: user.handle, domain: request.nextUrl.host, uri: request.nextUrl.origin, now,
    });
    await syncedWrite(() => saveWalletChallenge(user, command.address, message, now + WALLET_CHALLENGE_MS));
    return { message };
  }
  if (command.action === "wallet-link") {
    const message = await syncedRead(() => walletChallengeFor(user, command.address, now));
    if (!message) throw new DeskError("That signature request expired. Try linking again.", 409);
    if (!await verifyWalletSignature(command.address, message, command.signature as `0x${string}`)) {
      throw new DeskError("The signature doesn’t match this wallet.", 401);
    }
    const check = command.indexId ? await vaultCheck(command.indexId, [command.address]).catch(() => "no-shares" as const) : "no-shares";
    const unlocked = check === "held" && command.indexId ? [command.indexId] : [];
    return syncedWrite(() => {
      linkWallet(user, command.address, message, unlocked, now);
      return { desk: readDesk(user, stocks), unlocked: unlocked.length > 0, check };
    });
  }
  if (command.action === "gas") {
    // Testnet gas goes only to a wallet this account has proved it controls, a few times per account.
    if (!(await syncedRead(() => linkedWallets(user))).includes(command.address)) throw new DeskError("Link this wallet to your account first.", 409);
    if (!await syncedRead(() => gasDripAllowed(user))) throw new DeskError("This account has used its gas top-ups. Add a little Base Sepolia ETH to this wallet.", 429);
    const result = await dripGas(command.address).catch(() => { throw new DeskError("Couldn’t reach Base Sepolia. Try again.", 503); });
    if (result === "off") throw new DeskError("Gas top-ups aren’t available right now. Add a little Base Sepolia ETH to this wallet.", 503);
    if (result === "sent") await syncedWrite(() => recordGasDrip(user));
    return { gas: result };
  }
  if (command.action === "vault-permit") {
    // Only the owner may publish their index on-chain, and only from a wallet linked to their account, so the
    // vault's creator is always a wallet the owner proved they control.
    const publishers = await syncedRead(() => indexPublishers(command.indexId, user.id));
    if (!publishers?.owned) throw new DeskError("Only the creator can publish this index on-chain.", 403);
    if (!publishers.wallets.includes(command.address)) throw new DeskError("Link this wallet to your account first.", 409);
    const permit = await signPublishPermit(command.indexId, command.address);
    if (!permit) throw new DeskError("On-chain publishing isn’t set up on this server.", 503);
    return { permit };
  }
  if (command.action === "unlock-quote" || command.action === "unlock") {
    const publishers = await syncedRead(() => indexPublishers(command.indexId));
    if (!publishers) throw new DeskError("That index doesn’t exist.", 404);
    const payee = publishers.wallets[0] ?? MANDATE_PAYEE;
    if (!payee) throw new DeskError("Unlocking isn’t available right now.", 503);
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    if (command.action === "unlock-quote") {
      const quote = { payee, toCreator: publishers.wallets.length > 0 };
      await syncedWrite(() => saveUnlockQuote(user, command.indexId, quote));
      return { ...quote, cents: REMIX_UNLOCK_CENTS };
    }
    // Checked against the paid entitlement, not visibility: a basket that is public for now may be gated again.
    if (!await syncedRead(() => hasUnlock(user, command.indexId))) {
      // Only recipients this account was quoted count, so a creator's fee can't be redirected to Stockmix. With
      // no quote on record, the recipient a quote would name now is the only one accepted.
      const quoted = await syncedRead(() => unlockQuotes(user, command.indexId));
      const accepted = quoted.length ? quoted : [{ payee, toCreator: publishers.wallets.length > 0 }];
      const paid = await unlockPaymentRecipient({
        hash: command.hash as `0x${string}`, payers: await syncedRead(() => linkedWallets(user)),
        payees: accepted.map((quote) => quote.payee), cents: REMIX_UNLOCK_CENTS,
      });
      if (!paid) throw new DeskError("We couldn’t confirm that payment yet. Try again in a moment.", 409);
      const toCreator = accepted.find((quote) => same(quote.payee, paid))!.toCreator;
      await syncedWrite(() => recordUnlock(user, command.indexId, { tx: command.hash, toCreator }, now));
    }
    return { desk: await syncedRead(() => readDesk(user, stocks)) };
  }
  const wallets = await syncedRead(() => linkedWallets(user));
  if (!wallets.length) throw new DeskError("Link a wallet first.", 409);
  const check = await vaultCheck(command.indexId, wallets).catch((cause) => {
    if (cause instanceof DeskError) throw cause;
    throw new DeskError("Couldn’t reach Base Sepolia. Try again.", 503);
  });
  if (check === "unverified") {
    throw new DeskError("This vault wasn’t published from a wallet the creator has linked, so it can’t unlock the basket.", 409);
  }
  const holds = check === "held";
  return syncedWrite(() => {
    if (holds) grantVaultAccess(user, [command.indexId], now);
    return { desk: readDesk(user, stocks), unlocked: holds, check };
  });
}

/** Checks vault shares for `indexId`, counting the vault only if its owner (or Stockmix, for samples) published it. */
async function vaultCheck(indexId: string, wallets: `0x${string}`[]) {
  const publishers = await syncedRead(() => indexPublishers(indexId));
  if (!publishers) throw new DeskError("That index doesn’t exist.", 404);
  const trusted = publishers.sample ? (SAMPLE_PUBLISHER ? [SAMPLE_PUBLISHER] : []) : publishers.wallets;
  return checkVaultShares(indexId, wallets, trusted);
}

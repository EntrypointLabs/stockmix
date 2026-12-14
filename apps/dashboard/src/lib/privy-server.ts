import { importSPKI, jwtVerify } from "jose";
import { z } from "zod";

export function privySettings() {
  const appId = process.env.PRIVY_APP_ID?.trim() || process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim() || "";
  const key = process.env.PRIVY_VERIFICATION_KEY?.trim().replace(/\\n/g, "\n") || "";
  return { appId, key, configured: Boolean(appId && key), requested: Boolean(appId || key) };
}

/**
 * Password demo accounts are the only sign-in until Privy is set up. Once it is, they are hidden unless
 * MANDATE_ALLOW_DEMO_ACCOUNTS=1 keeps them as a secondary option (for judges who'd rather not use their email).
 */
export function demoAccountsAllowed(settings = privySettings()) {
  return !settings.requested || process.env.MANDATE_ALLOW_DEMO_ACCOUNTS === "1";
}

async function verifiedPayload(token: string, settings: ReturnType<typeof privySettings>) {
  const key = await importSPKI(settings.key, "ES256");
  const { payload } = await jwtVerify(token, key, {
    issuer: "privy.io", audience: settings.appId, algorithms: ["ES256"],
    requiredClaims: ["sub", "iat", "exp"],
  });
  const subject = typeof payload.sub === "string" && /^did:privy:[a-zA-Z0-9_-]+$/.test(payload.sub) ? payload.sub : null;
  return { payload, subject };
}

export async function verifyPrivyToken(token: string, settings = privySettings()) {
  return settings.configured ? (await verifiedPayload(token, settings)).subject : null;
}

/** Privy's SDK keeps this cookie fresh once "Return user data in an identity token" is on in its dashboard. */
export const PRIVY_IDENTITY_COOKIE = "privy-id-token";

const identityAccounts = z.array(z.object({ type: z.string(), address: z.string().optional(), email: z.string().optional() }));

/** The emails and wallets Privy has verified for a user, from their signed identity token. */
export async function verifyPrivyIdentity(token: string, settings = privySettings()) {
  if (!settings.configured) return null;
  const { payload, subject } = await verifiedPayload(token, settings);
  if (!subject || typeof payload.linked_accounts !== "string") return null;
  const accounts = identityAccounts.parse(JSON.parse(payload.linked_accounts));
  const lower = (values: (string | undefined)[]) => [...new Set(values.flatMap((value) => value ? [value.toLowerCase()] : []))];
  return {
    subject,
    emails: lower(accounts.map((item) => item.type === "email" ? item.address : ["google_oauth", "apple_oauth"].includes(item.type) ? item.email : undefined)),
    wallets: lower(accounts.map((item) => item.type === "wallet" && /^0x[0-9a-f]{40}$/i.test(item.address ?? "") ? item.address : undefined)),
  };
}

import { importSPKI, jwtVerify } from "jose";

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

export async function verifyPrivyToken(token: string, settings = privySettings()) {
  if (!settings.configured) return null;
  const key = await importSPKI(settings.key, "ES256");
  const { payload } = await jwtVerify(token, key, {
    issuer: "privy.io", audience: settings.appId, algorithms: ["ES256"],
    requiredClaims: ["sub", "iat", "exp"],
  });
  return typeof payload.sub === "string" && /^did:privy:[a-zA-Z0-9_-]+$/.test(payload.sub) ? payload.sub : null;
}

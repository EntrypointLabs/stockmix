/** Sends a crash to /api/client-error so it shows up in the server log. Never throws. */
export function reportError(error: unknown) {
  try {
    const e = error instanceof Error ? error : new Error(String(error));
    const body = JSON.stringify({
      message: e.message,
      digest: (e as Error & { digest?: string }).digest,
      stack: e.stack?.split("\n").slice(0, 12).join("\n"),
      path: location.pathname + location.search.replace(/(code|state|token)=[^&]*/g, "$1=…"),
      agent: navigator.userAgent,
    });
    const blob = new Blob([body], { type: "text/plain" });
    if (!navigator.sendBeacon?.("/api/client-error", blob)) void fetch("/api/client-error", { method: "POST", body, keepalive: true });
  } catch {}
}

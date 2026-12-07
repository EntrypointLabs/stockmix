"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/report-error";

/** Replaces the whole document when the root layout itself fails, so it carries its own styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { reportError(error); }, [error]);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#0a0b0d", color: "#fff", fontFamily: "system-ui, -apple-system, sans-serif" }}>
        <title>Stockmix</title>
        <div style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <p aria-hidden style={{ margin: "0 auto", width: 48, height: 48, borderRadius: 999, display: "grid", placeItems: "center", background: "#1e2025", color: "#fff", fontWeight: 700, fontSize: 20 }}>!</p>
          <h1 style={{ fontSize: 26, margin: "20px 0 8px", letterSpacing: "-0.02em" }}>Stockmix hit a problem</h1>
          <p style={{ margin: 0, color: "#c5c9d0" }}>Your money and orders are safe. Try again, or head back to Markets.</p>
          <div style={{ marginTop: 28, display: "flex", gap: 8, justifyContent: "center" }}>
            <button type="button" onClick={() => retry()} style={{ border: 0, borderRadius: 999, padding: "10px 20px", background: "#d93a40", color: "#fff", fontWeight: 600, fontSize: 14, cursor: "pointer" }}>Try again</button>
            <a href="/explore" style={{ borderRadius: 999, padding: "10px 20px", background: "#1e2025", color: "#fff", fontWeight: 600, fontSize: 14, textDecoration: "none" }}>Markets</a>
          </div>
        </div>
      </body>
    </html>
  );
}

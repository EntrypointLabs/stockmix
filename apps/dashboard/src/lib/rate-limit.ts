const hits = new Map<string, number[]>();
const MAX_KEYS = 5_000;

/**
 * A sliding-window limit kept in this server instance's memory. On serverless hosting each instance counts on its
 * own, so this slows a noisy client down rather than enforcing an exact global quota.
 */
export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()) {
  const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return { ok: false as const, retryAfter: Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000)) };
  }
  if (!hits.has(key) && hits.size >= MAX_KEYS) hits.clear();
  hits.set(key, [...recent, now]);
  return { ok: true as const, retryAfter: 0 };
}

export function resetRateLimits() {
  hits.clear();
}

/** Where sign-in and setup may send someone afterwards: only the app's own pages, never another site. */
export function safeNext(value: unknown, fallback = "/portfolio") {
  return typeof value === "string" && /^\/(?:create|portfolio|creator|profile|transfer|orders|explore|feed|cards(?:\/new)?|[icu]\/[\w-]+)(?:[?#]|$)/.test(value)
    ? value : fallback;
}

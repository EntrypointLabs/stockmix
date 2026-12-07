/*
 * An unpublished index, kept in this browser tab so a visitor can build before signing in and find their work
 * waiting when they come back from sign-in. Only read from client components after hydration.
 */

const PREFIX = "mandate-draft:";

export function readDraft<T>(key: string): Partial<T> {
  try {
    const raw = window.sessionStorage.getItem(PREFIX + key);
    const value: unknown = raw ? JSON.parse(raw) : null;
    return value && typeof value === "object" ? value as Partial<T> : {};
  } catch {
    return {};
  }
}

export function writeDraft(key: string, value: unknown) {
  try { window.sessionStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* private mode: nothing to keep */ }
}

export function clearDrafts() {
  try {
    for (const key of Object.keys(window.sessionStorage)) if (key.startsWith(PREFIX)) window.sessionStorage.removeItem(key);
  } catch { /* nothing stored */ }
}

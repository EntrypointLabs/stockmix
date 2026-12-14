"use client";

import { base64UrlToHex, hexToBase64Url } from "./base64url";
import type { Hex } from "viem";

/*
 * A card held on Base opens with a private key that travels after the # of its link, which browsers never send to a
 * server. The browser also keeps it, so the sender can copy the link again and signing in doesn't lose it.
 */

const slot = (code: string) => `stockmix-card-key:${code}`;

/** False when the browser refuses to store it, as some do in private windows. */
export function saveCardKey(code: string, key: Hex) {
  try { localStorage.setItem(slot(code), hexToBase64Url(key)); return true; } catch { return false; }
}

export function readCardKey(code: string): Hex | null {
  const inLink = location.pathname === `/c/${code}` ? base64UrlToHex(location.hash.slice(1)) : null;
  if (inLink) { saveCardKey(code, inLink); return inLink; }
  try { return base64UrlToHex(localStorage.getItem(slot(code)) ?? ""); } catch { return null; }
}

/** The link to share. Null when a card needs its key and this browser doesn't have it. */
export function cardUrl(card: { code: string; link: string | null }) {
  const url = `${location.origin}/c/${card.code}`;
  if (!card.link) return url;
  const key = readCardKey(card.code);
  return key && `${url}#${hexToBase64Url(key)}`;
}

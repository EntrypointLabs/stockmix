import { bytesToHex, hexToBytes, type Hex } from "viem";

/** A 32-byte key as 43 URL-safe characters, short enough for a small QR code. */
export const hexToBase64Url = (key: Hex) =>
  btoa(String.fromCharCode(...hexToBytes(key))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

export function base64UrlToHex(text: string): Hex | null {
  if (!/^[\w-]{43}$/.test(text)) return null;
  return bytesToHex(Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0)));
}

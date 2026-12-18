import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function createWebLinkCode(): string {
  return `wlc_${randomBytes(32).toString("base64url")}`;
}

export function webLinkCodeHash(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

export function verifyWebLinkCode(code: string, expectedHash: string | null): boolean {
  if (!expectedHash) return false;
  const actual = Buffer.from(webLinkCodeHash(code));
  const expected = Buffer.from(expectedHash);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function originFromReferer(referer: string | null): string | null {
  if (!referer) return null;
  try { return new URL(referer).origin; }
  catch { return null; }
}

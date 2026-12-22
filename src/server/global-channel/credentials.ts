import { randomBytes } from "node:crypto";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { hashSecret } from "@/server/connect/auth";

export const GLOBAL_CHANNEL_KEY_PREFIX = "lmk_global_";

export function createChannelKey(): { key: string; keyHash: string; keyPrefix: string } {
  const key = `${GLOBAL_CHANNEL_KEY_PREFIX}${randomBytes(24).toString("hex")}`;
  return { key, keyHash: hashSecret(key), keyPrefix: key.slice(0, GLOBAL_CHANNEL_KEY_PREFIX.length + 6) };
}

export function generateChannelPassword(): string {
  return randomBytes(18).toString("base64url");
}

/** scrypt con sal por contraseña: el mismo formato de las cuentas del CRM. */
export function hashChannelPassword(password: string): Promise<string> {
  return hashPassword(password);
}

export async function verifyChannelPassword(hash: string, password: string): Promise<boolean> {
  if (!password || password.length > 128) return false;
  return verifyPassword({ hash, password }).catch(() => false);
}

/** `x-channel-key` o `Authorization: Bearer`. Solo claves de canal global. */
export function extractChannelKey(headers: Headers): string | null {
  const bearer = /^Bearer\s+(.+)$/i.exec(headers.get("authorization") ?? "")?.[1];
  const key = (headers.get("x-channel-key") ?? bearer ?? "").trim();
  return key.startsWith(GLOBAL_CHANNEL_KEY_PREFIX) && key.length <= 128 ? key : null;
}

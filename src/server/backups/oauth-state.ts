import { randomUUID } from "node:crypto";
import { z } from "zod";
import { sealSecret, unsealSecret } from "@/lib/crypto";
import type { GoogleOAuthClient } from "./google-auth";

/**
 * Lo que hay que recordar mientras quien opera está en la pantalla de Google.
 * Viaja en una cookie httpOnly cifrada, atada a la persona y con diez minutos de
 * vida, así que abandonar la conexión a medias no altera la que ya funciona.
 */
export const BACKUP_OAUTH_COOKIE = "crm_backup_oauth";
export const BACKUP_OAUTH_PATH = "/api/admin/backups/oauth";
const TTL_SECONDS = 600;

const pendingSchema = z.object({
  state: z.string(),
  userId: z.string(),
  clientId: z.string(),
  clientSecret: z.string(),
  expiresAt: z.number(),
});

function cookie(value: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${BACKUP_OAUTH_COOKIE}=${value}; Path=${BACKUP_OAUTH_PATH}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function openBackupOAuthState(userId: string, client: GoogleOAuthClient): { state: string; setCookie: string } {
  const state = randomUUID();
  const sealed = sealSecret(JSON.stringify({ state, userId, ...client, expiresAt: Date.now() + TTL_SECONDS * 1000 }));
  return { state, setCookie: cookie(encodeURIComponent(sealed!), TTL_SECONDS) };
}

export const clearBackupOAuthCookie = cookie("", 0);

/** Devuelve el cliente pendiente solo a quien inició la conexión y a tiempo. */
export function readBackupOAuthState(cookieValue: string | undefined, userId: string, state: string): GoogleOAuthClient | null {
  if (!cookieValue?.startsWith("enc:v1:")) return null;
  const plain = unsealSecret(cookieValue);
  if (!plain) return null;
  const pending = pendingSchema.safeParse(JSON.parse(plain));
  if (!pending.success) return null;
  const { data } = pending;
  if (!state || data.state !== state || data.userId !== userId || data.expiresAt < Date.now()) return null;
  return { clientId: data.clientId, clientSecret: data.clientSecret };
}

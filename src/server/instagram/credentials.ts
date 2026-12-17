import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { newId } from "@/lib/db/ids";
import { decryptSecret, encryptSecret, sealSecret, unsealSecret } from "@/lib/crypto";
import { secretLast4 as vaultLast4 } from "@/lib/credentials/vault";
import { pickUnambiguousOrgRow } from "@/server/zernio/account-ref";

/**
 * 014 — Credenciales del canal de Instagram.
 *
 * Mismo contrato que las de WhatsApp (`server/whatsapp/credentials.ts`): el
 * token viaja descifrado solo en memoria y nunca sale en una respuesta de la
 * API — hacia fuera se expone únicamente su cola.
 */

export type InstagramCredentials = {
  id: string;
  organizationId: string;
  source: "zernio" | "meta";
  igUserId: string;
  accountRef: string | null;
  username: string | null;
  webhookSecret: string | null;
  status: "connected" | "reconnect_required";
  token: string;
};

type Row = typeof schema.instagramCredentials.$inferSelect;

function toCredentials(row: Row): InstagramCredentials | null {
  try {
    return {
      id: row.id,
      organizationId: row.organizationId,
      source: row.source as "zernio" | "meta",
      igUserId: row.igUserId,
      accountRef: row.accountRef,
      username: row.username,
      webhookSecret: unsealSecret(row.webhookSecret),
      status: row.status as "connected" | "reconnect_required",
      token: decryptSecret({
        cipher: row.tokenCipher,
        iv: row.tokenIv,
        tag: row.tokenTag,
      }),
    };
  } catch {
    return null;
  }
}

export async function getInstagramCredentialsByOrg(
  organizationId: string
): Promise<InstagramCredentials | null> {
  const rows = await getDb()
    .select()
    .from(schema.instagramCredentials)
    .where(eq(schema.instagramCredentials.organizationId, organizationId))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

/** Enrutado del webhook de Meta: `entry[].id` es el IG_ID del perfil. */
export async function getInstagramCredentialsByIgUserId(
  igUserId: string
): Promise<InstagramCredentials | null> {
  const rows = await getDb()
    .select()
    .from(schema.instagramCredentials)
    .where(eq(schema.instagramCredentials.igUserId, igUserId))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

/**
 * Enrutado del webhook de Zernio: el evento trae `account.id`, no el perfil.
 * `account_ref` no es único entre organizaciones: si dos negocios comparten la
 * referencia, el evento se descarta en lugar de entrar al CRM equivocado.
 */
export async function getInstagramCredentialsByAccountRef(
  accountRef: string
): Promise<InstagramCredentials | null> {
  const rows = await getDb()
    .select()
    .from(schema.instagramCredentials)
    .where(eq(schema.instagramCredentials.accountRef, accountRef));
  const owner = pickUnambiguousOrgRow(rows, "instagram", accountRef);
  return owner ? toCredentials(owner) : null;
}

export async function saveInstagramCredentials(input: {
  organizationId: string;
  source: "zernio" | "meta";
  igUserId: string;
  accountRef: string | null;
  username: string | null;
  token: string;
  webhookSecret: string | null;
}): Promise<void> {
  const db = getDb();
  const enc = encryptSecret(input.token);
  const existing = await getInstagramCredentialsByOrg(input.organizationId);

  const values = {
    organizationId: input.organizationId,
    source: input.source,
    igUserId: input.igUserId,
    accountRef: input.accountRef,
    username: input.username,
    tokenCipher: enc.cipher,
    tokenIv: enc.iv,
    tokenTag: enc.tag,
    webhookSecret: sealSecret(input.webhookSecret),
    status: "connected" as const,
    updatedAt: new Date(),
  };

  if (existing) {
    await db
      .update(schema.instagramCredentials)
      .set(values)
      .where(eq(schema.instagramCredentials.id, existing.id));
    return;
  }
  await db
    .insert(schema.instagramCredentials)
    .values({ id: newId("credentials"), ...values });
}

/** El token murió: se pausan los envíos y la UI pide reconectar. */
export async function markInstagramReconnectRequired(
  organizationId: string
): Promise<void> {
  await getDb()
    .update(schema.instagramCredentials)
    .set({ status: "reconnect_required", updatedAt: new Date() })
    .where(eq(schema.instagramCredentials.organizationId, organizationId));
}

export function tokenLast4(token: string): string {
  return vaultLast4(token);
}

/** Elimina las credenciales de Instagram de una organización. */
export async function deleteInstagramCredentials(
  organizationId: string
): Promise<void> {
  await getDb()
    .delete(schema.instagramCredentials)
    .where(scoped(schema.instagramCredentials.organizationId, organizationId));
}

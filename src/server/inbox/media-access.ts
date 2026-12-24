import { eq } from "drizzle-orm";
import { canManageTeam } from "@/lib/auth/team-roles";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/**
 * Adjunto que esta persona puede ver: el de su negocio y, si es asesor, solo
 * el de sus contactos. Null también cuando existe pero es ajeno, para no
 * revelar que existe.
 */
export async function findReadableAsset(
  session: SessionContext,
  assetId: string
): Promise<typeof schema.mediaAsset.$inferSelect | null> {
  if (!/^[\w.-]{1,64}$/.test(assetId)) return null;
  const db = getDb();
  const [asset] = await db
    .select()
    .from(schema.mediaAsset)
    .where(scoped(schema.mediaAsset.organizationId, session.organizationId, eq(schema.mediaAsset.id, assetId)))
    .limit(1);
  if (!asset || canManageTeam(session.role)) return asset ?? null;

  const [owned] = await db.select({ id: schema.conversation.id })
    .from(schema.message)
    .innerJoin(schema.conversation, eq(schema.conversation.id, schema.message.conversationId))
    .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
    .where(scoped(
      schema.message.organizationId,
      session.organizationId,
      eq(schema.message.mediaAssetId, assetId),
      eq(schema.contact.assignedUserId, session.userId)
    )).limit(1);
  return owned ? asset : null;
}

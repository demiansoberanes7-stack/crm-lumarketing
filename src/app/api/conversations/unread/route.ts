import { and, eq, inArray, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { canManageTeam } from "@/lib/auth/team-roles";
import { visibleInbox } from "@/server/nav-preferences";

export const dynamic = "force-dynamic";

/**
 * Total de no-leídos en un solo `SUM`. El badge del menú y la campana solo
 * necesitan la cifra: antes se descargaba la lista entera de conversaciones
 * solo para sumarla en el cliente. Solo cuentan los canales que la Bandeja
 * enseña: uno oculto dejaba un número que nadie podía bajar.
 */
export const GET = withAuth(async (session) => {
  const { channels } = await visibleInbox(session.organizationId);
  const db = getDb();
  const rows = await db
    .select({
      unread: sql<number>`coalesce(sum(${schema.conversation.unreadCount}), 0)::int`,
    })
    .from(schema.conversation)
    .innerJoin(schema.contact, eq(schema.contact.id, schema.conversation.contactId))
    .where(and(
      scoped(
        schema.conversation.organizationId,
        session.organizationId,
        eq(schema.conversation.isTest, false),
        inArray(schema.conversation.channel, channels)
      ),
      canManageTeam(session.role) ? undefined : eq(schema.contact.assignedUserId, session.userId)
    ));
  return Response.json({ unread: rows[0]?.unread ?? 0 });
});

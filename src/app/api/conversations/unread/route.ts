import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { authorizationScope } from "@/lib/auth/resource-access";
import { withBusinessContext } from "@/lib/tenant/request-context";

export const dynamic = "force-dynamic";

/**
 * Total de no-leídos en un solo `SUM`. El badge del menú y la campana solo
 * necesitan la cifra: antes se descargaba la lista entera de conversaciones
 * solo para sumarla en el cliente.
 */
export const GET = withBusinessContext("conversations:access", async (tenant) => {
  const readScope = authorizationScope(tenant, "conversations:read");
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
        tenant.organizationId,
        eq(schema.conversation.isTest, false)
      ),
      readScope.mode === "all" ? undefined : eq(schema.contact.assignedUserId, tenant.userId)
    ));
  return Response.json({ unread: rows[0]?.unread ?? 0 });
});

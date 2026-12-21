import { and, eq } from "drizzle-orm";
import { apiError, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const DELETE = withPermission("contratos:access", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const db = getDb();
  if (!canManageTeam(session.role)) {
    const [contract] = await db.select({ id: schema.contractDocument.id })
      .from(schema.contractDocument)
      .innerJoin(schema.contact, and(
        eq(schema.contact.id, schema.contractDocument.contactId),
        eq(schema.contact.organizationId, session.organizationId),
        eq(schema.contact.assignedUserId, session.userId)
      ))
      .where(scoped(schema.contractDocument.organizationId, session.organizationId, eq(schema.contractDocument.id, id)))
      .limit(1);
    if (!contract) return apiError(404, "not_found", "Contrato no encontrado.");
  }
  const deleted = await db
    .delete(schema.contractDocument)
    .where(scoped(
      schema.contractDocument.organizationId,
      session.organizationId,
      eq(schema.contractDocument.id, id)
    ))
    .returning({ id: schema.contractDocument.id });
  if (!deleted.length) return apiError(404, "not_found", "Contrato no encontrado.");
  return Response.json({ ok: true });
});

import { eq } from "drizzle-orm";
import { apiError, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const DELETE = withPermission("contratos:access", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const db = getDb();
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

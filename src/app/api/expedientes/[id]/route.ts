import { eq, inArray } from "drizzle-orm";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { ensureExpedientesSchema } from "@/server/expedientes/schema";

export const dynamic = "force-dynamic";

export const DELETE = withAuth(async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await ensureExpedientesSchema();
  const { id } = await ctx.params;
  const db = getDb();
  const rows = await db
    .select({ id: schema.expediente.id })
    .from(schema.expediente)
    .where(
      scoped(
        schema.expediente.organizationId,
        session.organizationId,
        eq(schema.expediente.id, id)
      )
    )
    .limit(1);
  if (!rows[0]) return apiError(404, "not_found", "Expediente no encontrado");

  const docs = await db
    .select({ id: schema.expedienteDocumento.id })
    .from(schema.expedienteDocumento)
    .where(
      scoped(
        schema.expedienteDocumento.organizationId,
        session.organizationId,
        eq(schema.expedienteDocumento.ownerId, id)
      )
    );
  const docIds = docs.map((doc) => doc.id);
  await db.transaction(async (tx) => {
    if (docIds.length > 0) {
      await tx
        .delete(schema.expedienteDocumento)
        .where(
          scoped(
            schema.expedienteDocumento.organizationId,
            session.organizationId,
            inArray(schema.expedienteDocumento.id, docIds)
          )
        );
    }
    await tx
      .delete(schema.expediente)
      .where(
        scoped(
          schema.expediente.organizationId,
          session.organizationId,
          eq(schema.expediente.id, id)
        )
      );
  });
  return Response.json({ ok: true });
});

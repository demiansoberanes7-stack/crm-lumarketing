import { advisorId, withOwnRecord } from "@/server/auth/advisor-scope";
import { and, eq, inArray } from "drizzle-orm";
import { unlink } from "node:fs/promises";
import { z } from "zod";
import { resolveMediaFile } from "@/server/media-path";
import { cancelRentalContract } from "@/server/rentas/service";
import { apiError, parseBody } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { ensureRentasSchema } from "@/server/rentas/schema";
import { validateProjectMember } from "@/server/projects/members";

export const dynamic = "force-dynamic";

const patchSchema = z.union([
  z.object({ assignedUserId: z.string().min(1).max(255).nullable() }),
  z.object({ status: z.literal("cancelado") }),
]);

export const PATCH = withOwnRecord("rental", "Crédito no encontrado", async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await ensureRentasSchema();
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  if ("status" in body.data) {
    const cancelled = await cancelRentalContract(session.organizationId, id);
    return cancelled ? Response.json({ ok: true }) : apiError(404, "not_found", "Crédito no encontrado");
  }
  if (advisorId(session)) return apiError(403, "forbidden", "Solo administración puede reasignar un crédito.");
  try {
    await validateProjectMember(session.organizationId, body.data.assignedUserId);
  } catch {
    return apiError(422, "invalid_assignee", "El responsable debe pertenecer a este equipo.");
  }
  const updated = await getDb().update(schema.rentalContract)
    .set({ assignedUserId: body.data.assignedUserId, updatedAt: new Date() })
    .where(scoped(schema.rentalContract.organizationId, session.organizationId, eq(schema.rentalContract.id, id)))
    .returning({ id: schema.rentalContract.id });
  if (!updated[0]) return apiError(404, "not_found", "Crédito no encontrado");
  return Response.json({ ok: true });
});

export const DELETE = withOwnRecord("rental", "Crédito no encontrado", async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const db = getDb();
  const contract = await db
    .select({ id: schema.rentalContract.id })
    .from(schema.rentalContract)
    .where(
      scoped(
        schema.rentalContract.organizationId,
        session.organizationId,
        eq(schema.rentalContract.id, id)
      )
    )
    .limit(1);
  if (!contract[0]) return apiError(404, "not_found", "Crédito no encontrado");

  const charges = await db
    .select({ id: schema.charge.id, paid: schema.charge.paidAmount })
    .from(schema.charge)
    .where(scoped(schema.charge.organizationId, session.organizationId, eq(schema.charge.rentalContractId, id)));
  // Lo cobrado es historia del negocio: borrarlo cambiaba el Balance de meses pasados.
  if (charges.some((row) => row.paid > 0)) {
    return apiError(409, "has_income", "Este crédito ya tiene pagos cobrados. Cancélalo: deja de cobrarse y tus ingresos se conservan.");
  }
  const chargeIds = charges.map((row) => row.id);
  const documents = scoped(schema.expedienteDocumento.organizationId, session.organizationId, and(eq(schema.expedienteDocumento.scope, "contrato"), eq(schema.expedienteDocumento.ownerId, id)));
  const files = await db.select({ path: schema.expedienteDocumento.storagePath }).from(schema.expedienteDocumento).where(documents);

  await db.transaction(async (tx) => {
    if (chargeIds.length > 0) {
      await tx
        .delete(schema.charge)
        .where(
          scoped(
            schema.charge.organizationId,
            session.organizationId,
            inArray(schema.charge.id, chargeIds)
          )
        );
    }
    await tx.delete(schema.expedienteDocumento).where(documents);
    await tx.delete(schema.expedienteFolder).where(scoped(schema.expedienteFolder.organizationId, session.organizationId, and(eq(schema.expedienteFolder.scope, "contrato"), eq(schema.expedienteFolder.ownerId, id))));
    await tx
      .delete(schema.rentalContract)
      .where(
        scoped(
          schema.rentalContract.organizationId,
          session.organizationId,
          eq(schema.rentalContract.id, id)
        )
      );
  });

  await Promise.all(files.map(async (file) => {
    const absolute = resolveMediaFile(session.organizationId, ...file.path.split("/"));
    if (absolute) await unlink(absolute).catch(() => undefined);
  }));
  return Response.json({ ok: true, deletedCharges: chargeIds.length });
});

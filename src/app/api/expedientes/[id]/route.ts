import { unlink } from "node:fs/promises";
import { resolveMediaFile } from "@/server/media-path";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { ensureExpedientesSchema } from "@/server/expedientes/schema";
import { validateProjectMember } from "@/server/projects/members";
import { hasPermission } from "@/lib/auth/permissions";
import { contactExists } from "@/server/auth/advisor-scope";
import { setExpedienteContact } from "@/server/expedientes/balance";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
  /** Cliente de la negociación: une su cierre con la campaña que lo trajo. */
  contactId: z.string().min(1).max(255).nullable().optional(),
}).refine((value) => value.assignedUserId !== undefined || value.contactId !== undefined, "Indica qué quieres cambiar.");

export const PATCH = withPermission("expedientes:access", async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await ensureExpedientesSchema();
  const { id } = await ctx.params;
  const [existing] = await getDb().select({ assignedUserId: schema.expediente.assignedUserId })
    .from(schema.expediente)
    .where(scoped(schema.expediente.organizationId, session.organizationId, eq(schema.expediente.id, id)))
    .limit(1);
  if (!existing || (!canManageTeam(session.role) && existing.assignedUserId !== session.userId)) {
    return apiError(404, "not_found", "Expediente no encontrado");
  }
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const { contactId } = body.data;
  if (contactId && !(await contactExists(session, contactId))) return apiError(422, "invalid_contact", "Elige un cliente de tu lista.");
  if (contactId !== undefined) await setExpedienteContact(session.organizationId, id, contactId, session.userId);
  if (body.data.assignedUserId === undefined) return Response.json({ ok: true });
  const assignedUserId = canManageTeam(session.role) ? body.data.assignedUserId : session.userId;
  if (canManageTeam(session.role)) {
    try {
      await validateProjectMember(session.organizationId, assignedUserId);
    } catch {
      return apiError(422, "invalid_assignee", "El responsable debe pertenecer a este equipo.");
    }
  }
  const updated = await getDb().update(schema.expediente)
    .set({ assignedUserId })
    .where(scoped(schema.expediente.organizationId, session.organizationId, eq(schema.expediente.id, id)))
    .returning({ id: schema.expediente.id });
  if (!updated[0]) return apiError(404, "not_found", "Expediente no encontrado");
  return Response.json({ ok: true });
});

export const DELETE = withPermission("expedientes:access", async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await ensureExpedientesSchema();
  const { id } = await ctx.params;
  const db = getDb();
  const rows = await db
    .select({ id: schema.expediente.id, assignedUserId: schema.expediente.assignedUserId, expectedGainCents: schema.expediente.expectedGainCents })
    .from(schema.expediente)
    .where(
      scoped(
        schema.expediente.organizationId,
        session.organizationId,
        eq(schema.expediente.id, id)
      )
    )
    .limit(1);
  if (!rows[0] || (!canManageTeam(session.role) && rows[0].assignedUserId !== session.userId)) {
    return apiError(404, "not_found", "Expediente no encontrado");
  }
  if (rows[0].expectedGainCents !== null && !hasPermission(session.role, "finances:access")) {
    return apiError(409, "has_balance", "Este expediente tiene un balance capturado. Pide a administración que lo elimine.");
  }

  const docs = await db
    .select({ id: schema.expedienteDocumento.id, storagePath: schema.expedienteDocumento.storagePath })
    .from(schema.expedienteDocumento)
    .where(
      scoped(
        schema.expedienteDocumento.organizationId,
        session.organizationId,
        eq(schema.expedienteDocumento.scope, "expediente"),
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
    await tx.delete(schema.expedienteFolder).where(scoped(
      schema.expedienteFolder.organizationId,
      session.organizationId,
      eq(schema.expedienteFolder.scope, "expediente"),
      eq(schema.expedienteFolder.ownerId, id)
    ));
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
  // Ya sin filas que los nombren, los PDF quedaban para siempre en el servidor.
  await Promise.all(docs.map(async (doc) => {
    const absolute = resolveMediaFile(session.organizationId, ...doc.storagePath.split("/"));
    if (absolute) await unlink(absolute).catch(() => undefined);
  }));
  return Response.json({ ok: true });
});

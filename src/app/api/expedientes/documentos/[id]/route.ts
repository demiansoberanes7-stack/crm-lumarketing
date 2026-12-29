import { unlink } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { apiError, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { contentDisposition, resolveMediaFile } from "@/server/media-path";
import { requestedView, streamFile } from "@/server/files/serve";
import { ensureExpedientesSchema } from "@/server/expedientes/schema";
import { validateExpedienteOwner, type ExpedienteScope } from "@/server/expedientes/folders";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

export const GET = withPermission("expedientes:access", async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await ensureExpedientesSchema();
  const { id } = await ctx.params;
  const [doc] = await getDb()
    .select()
    .from(schema.expedienteDocumento)
    .where(scoped(schema.expedienteDocumento.organizationId, session.organizationId, eq(schema.expedienteDocumento.id, id)))
    .limit(1);
  if (!doc || !(await validateExpedienteOwner({ organizationId: session.organizationId, scope: doc.scope as ExpedienteScope, ownerId: doc.ownerId, access: { userId: session.userId, admin: canManageTeam(session.role) } }))) return apiError(404, "not_found", "Documento no encontrado");
  const absolute = resolveMediaFile(session.organizationId, ...doc.storagePath.split("/"));
  if (!absolute) return apiError(422, "invalid_path", "Ruta inválida");
  const response = await streamFile(req, session.organizationId, { path: absolute, mime: null, kind: "original" }, {
    "content-type": "application/pdf",
    "content-disposition": contentDisposition(requestedView(req).download ? "attachment" : "inline", doc.name),
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
  });
  return response ?? apiError(404, "not_found", "El archivo ya no existe");
});

export const DELETE = withPermission("expedientes:access", async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await ensureExpedientesSchema();
  const { id } = await ctx.params;
  const db = getDb();
  const [doc] = await db.select({ storagePath: schema.expedienteDocumento.storagePath, scope: schema.expedienteDocumento.scope, ownerId: schema.expedienteDocumento.ownerId })
    .from(schema.expedienteDocumento)
    .where(scoped(schema.expedienteDocumento.organizationId, session.organizationId, eq(schema.expedienteDocumento.id, id)))
    .limit(1);
  if (!doc || !(await validateExpedienteOwner({ organizationId: session.organizationId, scope: doc.scope as ExpedienteScope, ownerId: doc.ownerId, access: { userId: session.userId, admin: canManageTeam(session.role) } }))) return apiError(404, "not_found", "Documento no encontrado");
  const absolute = resolveMediaFile(session.organizationId, ...doc.storagePath.split("/"));
  if (!absolute) return apiError(422, "invalid_path", "Ruta inválida");
  await db.delete(schema.expedienteDocumento)
    .where(scoped(schema.expedienteDocumento.organizationId, session.organizationId, eq(schema.expedienteDocumento.id, id)));
  await unlink(absolute).catch(() => undefined);
  return Response.json({ ok: true });
});

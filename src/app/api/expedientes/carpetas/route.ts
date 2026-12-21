import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { createExpedienteSubfolder, deleteExpedienteFolder, listAllExpedienteFolders, listExpedienteFolders, validateExpedienteOwner } from "@/server/expedientes/folders";
import { ensureExpedientesSchema } from "@/server/expedientes/schema";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";
const scopeSchema = z.enum(["contrato", "cliente", "expediente"]);

export const GET = withPermission("expedientes:access", async (session, req: Request) => {
  const query = new URL(req.url).searchParams;
  if (query.get("all") === "true") {
    if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración puede consultar todas las carpetas.");
    return Response.json({ folders: await listAllExpedienteFolders(session.organizationId) });
  }
  const scope = scopeSchema.safeParse(query.get("scope"));
  const ownerId = query.get("ownerId")?.trim();
  if (!scope.success || !ownerId) return apiError(422, "invalid_scope", "Scope u ownerId inválidos.");
  if (!(await validateExpedienteOwner({ organizationId: session.organizationId, scope: scope.data, ownerId, access: { userId: session.userId, admin: canManageTeam(session.role) } }))) return apiError(404, "owner_not_found", "No se encontró el expediente asignado.");
  return Response.json({ folders: await listExpedienteFolders({ organizationId: session.organizationId, scope: scope.data, ownerId }) });
});

const createSchema = z.object({
  scope: scopeSchema,
  ownerId: z.string().trim().min(1).max(255),
  name: z.string().trim().min(1).max(80),
  parentPath: z.string().trim().max(500).nullable().optional(),
});

export const POST = withPermission("expedientes:access", async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  if (!(await validateExpedienteOwner({ organizationId: session.organizationId, scope: body.data.scope, ownerId: body.data.ownerId, access: { userId: session.userId, admin: canManageTeam(session.role) } }))) return apiError(404, "owner_not_found", "No se encontró el expediente asignado.");
  const folder = await createExpedienteSubfolder({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    ...body.data,
  });
  if (!folder) return apiError(422, "invalid_folder", "No se pudo crear la carpeta. Revisa el nombre y la carpeta principal.");
  return Response.json({ folder }, { status: 201 });
});

export const DELETE = withPermission("expedientes:access", async (session, req: Request) => {
  await ensureExpedientesSchema();
  const query = new URL(req.url).searchParams;
  const scope = scopeSchema.safeParse(query.get("scope"));
  const ownerId = query.get("ownerId")?.trim();
  const folderId = query.get("folderId")?.trim();
  if (!scope.success || !ownerId || !folderId) return apiError(422, "invalid_folder", "Scope, ownerId o folderId inválidos.");
  if (!(await validateExpedienteOwner({ organizationId: session.organizationId, scope: scope.data, ownerId, access: { userId: session.userId, admin: canManageTeam(session.role) } }))) return apiError(404, "owner_not_found", "No se encontró el expediente asignado.");
  const deleted = await deleteExpedienteFolder({ organizationId: session.organizationId, scope: scope.data, ownerId, folderId });
  if (!deleted) return apiError(404, "not_found", "Carpeta no encontrada.");
  return Response.json({ ok: true });
});

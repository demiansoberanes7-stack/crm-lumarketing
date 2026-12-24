import { apiError, withAuth, parseBody } from "@/lib/api";
import { z } from "zod";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getProject, archiveProject, unarchiveProject, deleteProject } from "@/server/projects/service";
import { getSupplierById } from "@/server/suppliers";
import { validateProjectMember } from "@/server/projects/members";
import { projectErrorResponse } from "@/server/projects/errors";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

/** GET — obtener proyecto con etapa actual */
export const GET = withAuth(async (session, _req, { params }) => {
  const { id } = await params;
  const project = await getProject(session.organizationId, id, canManageTeam(session.role) ? undefined : session.userId);
  if (!project) return apiError(404, "not_found", "Proyecto no encontrado");
  return Response.json({ project });
});

/** POST — archivar / desarchivar proyecto */
export const POST = withAuth(async (session, req: Request, { params }) => {
  const { id } = await params;
  if (!canManageTeam(session.role) && !await getProject(session.organizationId, id, session.userId)) {
    return apiError(404, "not_found", "Proyecto no encontrado");
  }
  const body = await parseBody(req, z.object({
    action: z.enum(["archive", "unarchive"]),
  }).strict());
  if (!body.ok) return body.response;

  try {
    const result = body.data.action === "archive"
      ? await archiveProject(session.organizationId, id)
      : await unarchiveProject(session.organizationId, id);
    return Response.json(result);
  } catch (error) {
    return projectErrorResponse(error);
  }
});

export const PATCH = withAuth(async (session, req: Request, { params }) => {
  const { id } = await params;
  if (!canManageTeam(session.role) && !await getProject(session.organizationId, id, session.userId)) {
    return apiError(404, "not_found", "Proyecto no encontrado");
  }
  const body = await parseBody(req, z.object({
    name: z.string().trim().min(1).max(255).optional(),
    contactId: z.string().min(1).nullable().optional(),
    supplierId: z.string().min(1).nullable().optional(),
    service: z.string().max(100).nullable().optional(),
    estado: z.enum(["activo", "reunion", "cerrado"]).optional(),
    prioridad: z.enum(["alta", "media", "baja"]).nullable().optional(),
    notas: z.string().max(10000).nullable().optional(),
    riesgo: z.enum(["bajo", "medio", "alto"]).nullable().optional(),
    assignedUserId: z.string().min(1).nullable().optional(),
  }).strict());
  if (!body.ok) return body.response;
  if (!canManageTeam(session.role) && body.data.assignedUserId !== undefined) {
    return apiError(403, "forbidden", "Solo administración puede cambiar al responsable del proyecto.");
  }
  const saved = await getProject(session.organizationId, id);
  const tooLong = textOverLimit([
    { label: "El nombre del proyecto", value: body.data.name, max: PDF_TEXT_LIMITS.projectName, previous: saved?.name },
    { label: "Notas", value: body.data.notas, max: PDF_TEXT_LIMITS.projectDescription, previous: saved?.notas },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);
  const db = getDb();
  try { await validateProjectMember(session.organizationId, body.data.assignedUserId); }
  catch (error) { return projectErrorResponse(error); }
  if (body.data.contactId) {
    const [contact] = await db.select({ id: schema.contact.id }).from(schema.contact).where(scoped(schema.contact.organizationId, session.organizationId, eq(schema.contact.id, body.data.contactId)));
    if (!contact) return apiError(422, "invalid_contact", "El contacto no pertenece a tu organización");
  }
  if (body.data.supplierId && !(await getSupplierById(session.organizationId, body.data.supplierId))) {
    return apiError(422, "invalid_supplier", "El proveedor ya no existe.");
  }
  // Contacto y proveedor se excluyen: elegir uno suelta al otro.
  const party = body.data.contactId ? { supplierId: null } : body.data.supplierId ? { contactId: null } : {};
  const [project] = await db.update(schema.project).set({ ...body.data, ...party, updatedAt: new Date() }).where(scoped(schema.project.organizationId, session.organizationId, eq(schema.project.id, id))).returning();
  if (!project) return apiError(404, "not_found", "Proyecto no encontrado");
  return Response.json({ project });
});

/** DELETE — eliminar proyecto archivado */
export const DELETE = withAuth(async (session, _req: Request, { params }) => {
  const { id } = await params;
  if (!canManageTeam(session.role) && !await getProject(session.organizationId, id, session.userId)) {
    return apiError(404, "not_found", "Proyecto no encontrado");
  }
  try {
    const result = await deleteProject(session.organizationId, id);
    return Response.json(result);
  } catch (error) {
    return projectErrorResponse(error);
  }
});

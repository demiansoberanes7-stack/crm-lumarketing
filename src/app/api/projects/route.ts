import { partyError } from "@/server/party";
import { advisorId, canAccess } from "@/server/auth/advisor-scope";
import { z } from "zod";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { apiError, intParam, parseBody, withAuth } from "@/lib/api";
import { listProjects, createProject } from "@/server/projects/service";
import { projectErrorResponse } from "@/server/projects/errors";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

/** GET — listar proyectos */
export const GET = withAuth(async (session, req: Request) => {
  const url = new URL(req.url);
  const estado = url.searchParams.get("estado") ?? undefined;
  const archivedParam = url.searchParams.get("archived");
  const archived = archivedParam === "true" ? true : archivedParam === "false" ? false : undefined;
  const limit = intParam(url, "limit", { fallback: 50, min: 1, max: 100 });
  const offset = intParam(url, "offset", { fallback: 0 });

  const projects = await listProjects(session.organizationId, {
    estado,
    archived,
    assignedUserId: canManageTeam(session.role) ? undefined : session.userId,
    limit,
    offset,
  });
  return Response.json({ projects });
});

const postSchema = z.object({
  name: z.string().trim().min(1).max(255),
  contactId: z.string().nullable().optional(),
  supplierId: z.string().nullable().optional(),
  service: z.string().max(100).nullable().optional(),
  projectType: z.string().trim().min(1).max(50).optional(),
  // Cotización que originó el proyecto: queda vinculada en project_quote
  // (una cotización solo puede tener un proyecto).
  quoteId: z.string().trim().min(1).max(255).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa el formato AAAA-MM-DD").nullable().optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa el formato AAAA-MM-DD").nullable().optional(),
  estado: z.enum(["activo", "reunion", "cerrado"]).optional(),
  prioridad: z.enum(["alta", "media", "baja"]).nullable().optional(),
  riesgo: z.enum(["bajo", "medio", "alto"]).nullable().optional(),
  notas: z.string().nullable().optional(),
  assignedUserId: z.string().nullable().optional(),
});

/** POST — crear proyecto */
export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;

  const invalid = await partyError(session, body.data);
  if (invalid) return invalid;
  if (body.data.quoteId && !(await canAccess(session, "quote", body.data.quoteId))) {
    return apiError(422, "invalid_quote", "La cotización no existe o no está asignada a ti.");
  }
  const tooLong = textOverLimit([
    { label: "El nombre del proyecto", value: body.data.name, max: PDF_TEXT_LIMITS.projectName },
    { label: "La descripción", value: body.data.notas, max: PDF_TEXT_LIMITS.projectDescription },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);
  try {
  const id = await createProject(session.organizationId, {
    name: body.data.name,
    contactId: body.data.contactId ?? undefined,
    supplierId: body.data.supplierId ?? undefined,
    quoteId: body.data.quoteId,
    service: body.data.service ?? undefined,
    projectType: body.data.projectType,
    startDate: body.data.startDate ? new Date(`${body.data.startDate}T00:00:00.000Z`) : null,
    endDate: body.data.endDate ? new Date(`${body.data.endDate}T00:00:00.000Z`) : null,
    estado: body.data.estado,
    prioridad: body.data.prioridad ?? undefined,
    riesgo: body.data.riesgo ?? undefined,
    notas: body.data.notas ?? undefined,
    // Lo que crea un asesor queda a su cargo; sin responsable dejaría de verlo.
    assignedUserId: advisorId(session) ?? body.data.assignedUserId ?? undefined,
  });
  return Response.json({ ok: true, projectId: id }, { status: 201 });
  } catch (error) { return projectErrorResponse(error); }
});

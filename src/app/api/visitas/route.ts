import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import {
  createVisita,
  listVisitas,
  VisitaError,
  VISITA_KINDS,
} from "@/server/visitas/service";

export const dynamic = "force-dynamic";

export const GET = withPermission("agenda", "view",async (session) => {
  if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
  const visitas = await listVisitas(session.organizationId, session);
  return Response.json({ visitas });
});

export const POST = withPermission("agenda", "create",async (session, req: Request) => {
  const rol = normalizarRol(session.role);
  if (!rol) return apiError(403, "forbidden", "Sin permiso");
  const parsed = await parseBody(
    req,
    z.object({
      propertyId: z.string().min(1),
      listingId: z.string().nullable().optional(),
      leadId: z.string().nullable().optional(),
      contactId: z.string().nullable().optional(),
      advisorUserId: z.string().nullable().optional(),
      kind: z.enum(VISITA_KINDS).default("visita"),
      scheduledAt: z.string().datetime(),
      durationMinutes: z.number().int().min(15).max(480).default(60),
      notes: z.string().max(2000).nullable().optional(),
    })
  );
  if (!parsed.ok) return parsed.response;

  try {
    const result = await createVisita(session.organizationId, session, {
      ...parsed.data,
      advisorUserId: rol === "asesor" ? session.userId : parsed.data.advisorUserId ?? session.userId,
      scheduledAt: new Date(parsed.data.scheduledAt),
    });
    return Response.json({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    if (error instanceof VisitaError) {
      const status = error.code === "forbidden" ? 403 : error.code === "not_found" ? 404 : error.code === "slot_taken" ? 409 : 422;
      return apiError(status, error.code, error.message);
    }
    throw error;
  }
});

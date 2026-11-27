import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { createVisita, listVisitas, VISITA_KINDS } from "@/server/visitas/service";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
  const visitas = await listVisitas(session.organizationId, session);
  return Response.json({ visitas });
});

export const POST = withAuth(async (session, req: Request) => {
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

  const id = await createVisita(session.organizationId, session.userId, {
    ...parsed.data,
    advisorUserId: rol === "asesor" ? session.userId : parsed.data.advisorUserId ?? session.userId,
    scheduledAt: new Date(parsed.data.scheduledAt),
  });
  return Response.json({ ok: true, id }, { status: 201 });
});

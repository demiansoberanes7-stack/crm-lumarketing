import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { transitionVisitaStatus, VISITA_STATUSES } from "@/server/visitas/service";

export const dynamic = "force-dynamic";

export const PATCH = withAuth(async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const parsed = await parseBody(
    req,
    z.object({
      status: z.enum(VISITA_STATUSES),
      reason: z.string().max(500).nullable().optional(),
      scheduledAt: z.string().datetime().nullable().optional(),
    })
  );
  if (!parsed.ok) return parsed.response;

  const res = await transitionVisitaStatus(session.organizationId, session, id, {
    status: parsed.data.status,
    reason: parsed.data.reason,
    scheduledAt: parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : null,
  });
  if (!res.ok) {
    return apiError(res.status ?? 400, res.status === 403 ? "forbidden" : "not_found", "No se pudo actualizar la visita");
  }
  return Response.json({ ok: true });
});

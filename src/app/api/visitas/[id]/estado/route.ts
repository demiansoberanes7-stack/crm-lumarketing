import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { transitionVisitaStatus, VISITA_STATUSES } from "@/server/visitas/service";

export const dynamic = "force-dynamic";

export const PATCH = withPermission("agenda", "edit",async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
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
    const status = res.code === "forbidden" ? 403 : res.code === "not_found" ? 404 : res.code === "invalid_transition" || res.code === "slot_taken" ? 409 : 422;
    return apiError(status, res.code, res.message);
  }
  return Response.json({ ok: true, bookingId: res.bookingId });
});

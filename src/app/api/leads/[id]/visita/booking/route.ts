import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { bookingVisita } from "@/server/pipeline-inmobiliario/service";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };
const bodySchema = z.object({ scheduledAt: z.string().min(1), durationMinutes: z.number().int().min(1).max(1440).optional(), notes: z.string().max(2000).optional().nullable() });

export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  try {
    return Response.json(await bookingVisita({ session, leadId: id, scheduledAt: body.data.scheduledAt, durationMinutes: body.data.durationMinutes, notes: body.data.notes ?? null }), { status: 201 });
  } catch (_err: unknown) {
    const e = _err as { status?: number; code?: string; message?: string };
    return apiError(e?.status ?? 500, e?.code ?? "internal", e?.message ?? "Error interno");
  }
});

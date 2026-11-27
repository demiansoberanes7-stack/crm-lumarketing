import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { avanzarLead } from "@/server/pipeline-inmobiliario/service";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };
const bodySchema = z.object({ toStageKey: z.string().min(1) });

export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  try {
    const result = await avanzarLead({ session, leadId: id, toStageKey: body.data.toStageKey });
    return Response.json(result);
  } catch (_err: unknown) {
    const e = _err as { status?: number; code?: string; message?: string };
    return apiError(e?.status ?? 500, e?.code ?? "internal", e?.message ?? "Error interno");
  }
});

import { z } from "zod";
import type { LossReason } from "@/lib/types";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { perderLead } from "@/server/pipeline-inmobiliario/service";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };
const bodySchema = z.object({ lossReason: z.string().min(1), lossNote: z.string().max(500).optional().nullable() });

export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  try {
    const result = await perderLead({ session, leadId: id, lossReason: body.data.lossReason as LossReason, lossNote: body.data.lossNote ?? null });
    return Response.json(result);
  } catch (_err: unknown) {
    const e = _err as { status?: number; code?: string; message?: string };
    return apiError(e?.status ?? 500, e?.code ?? "internal", e?.message ?? "Error interno");
  }
});

import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { asignarLead } from "@/server/pipeline-inmobiliario/service";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };
const bodySchema = z.object({ userId: z.string().min(1).max(255) });

export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  try {
    return Response.json(await asignarLead({ session, leadId: id, userId: body.data.userId }));
  } catch (_err: unknown) {
    const e = _err as { status?: number; code?: string; message?: string };
    return apiError(e?.status ?? 500, e?.code ?? "internal", e?.message ?? "Error interno");
  }
});

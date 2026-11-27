import { apiError, withAuth } from "@/lib/api";
import { ganarLead } from "@/server/pipeline-inmobiliario/service";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

export const POST = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  try {
    return Response.json(await ganarLead({ session, leadId: id }));
  } catch (_err: unknown) {
    const e = _err as { status?: number; code?: string; message?: string };
    return apiError(e?.status ?? 500, e?.code ?? "internal", e?.message ?? "Error interno");
  }
});

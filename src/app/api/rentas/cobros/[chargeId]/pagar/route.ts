import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { recordChargePayment } from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const POST = withAuth(
  async (session, req: Request, ctx: { params: Promise<{ chargeId: string }> }) => {
    if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
    const { chargeId } = await ctx.params;
    const parsed = await parseBody(
      req,
      z.object({
        amountCents: z.number().int().positive().optional(),
        method: z.enum(["spei", "efectivo", "tarjeta", "cheque", "otro"]).default("spei"),
        reference: z.string().max(255).nullable().optional(),
      })
    );
    if (!parsed.ok) return parsed.response;
    const result = await recordChargePayment(
      session.organizationId,
      session.userId,
      chargeId,
      parsed.data
    );
    if (!result.ok) return apiError(404, "not_found", "Cobro no encontrado");
    return Response.json(result);
  }
);

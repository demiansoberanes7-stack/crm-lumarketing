import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { centsSchema, requestHash, requireIdempotencyKey } from "@/server/rentas/domain";
import { rentalErrorResponse } from "@/server/rentas/http";
import { recordChargePayment } from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const POST = withPermission("rentas", "edit",async (session, req: Request, ctx: { params: Promise<{ chargeId: string }> }) => {
  try {
    if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
    const { chargeId } = await ctx.params;
    const parsed = await parseBody(req, z.object({
      amountCents: centsSchema.optional(),
      method: z.enum(["spei", "efectivo", "tarjeta", "cheque", "otro"]).default("spei"),
      reference: z.string().max(255).nullable().optional(),
    }));
    if (!parsed.ok) return parsed.response;
    const result = await recordChargePayment(session.organizationId, session, chargeId, {
      ...parsed.data,
      idempotencyKey: requireIdempotencyKey(req),
      requestHash: requestHash(parsed.data),
    });
    return Response.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    return rentalErrorResponse(error);
  }
});

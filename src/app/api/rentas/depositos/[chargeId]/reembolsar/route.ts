import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { centsSchema, requestHash, requireIdempotencyKey } from "@/server/rentas/domain";
import { rentalErrorResponse } from "@/server/rentas/http";
import { refundRentalDeposit } from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const POST = withPermission("rentas", "edit",async (session, req: Request, ctx: { params: Promise<{ chargeId: string }> }) => {
  try {
    if (normalizarRol(session.role) !== "administrador") {
      return apiError(403, "forbidden", "Solo administrador puede reembolsar depósitos");
    }
    const { chargeId } = await ctx.params;
    const parsed = await parseBody(req, z.object({
      amountCents: centsSchema,
      method: z.enum(["spei", "efectivo", "tarjeta", "cheque", "otro"]),
      reference: z.string().max(255).nullable().optional(),
      reason: z.string().trim().min(1).max(500),
    }));
    if (!parsed.ok) return parsed.response;
    const result = await refundRentalDeposit(session.organizationId, session, {
      ...parsed.data,
      chargeId,
      idempotencyKey: requireIdempotencyKey(req),
      requestHash: requestHash(parsed.data),
    });
    return Response.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    return rentalErrorResponse(error);
  }
});

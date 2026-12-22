import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { centsSchema, requestHash, requireIdempotencyKey } from "@/server/rentas/domain";
import { rentalErrorResponse } from "@/server/rentas/http";
import { applyRentalCredit } from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const POST = withPermission("rentas", "edit",async (session, req: Request) => {
  try {
    if (normalizarRol(session.role) !== "administrador") {
      return apiError(403, "forbidden", "Solo administrador puede aplicar créditos");
    }
    const parsed = await parseBody(req, z.object({
      sourceChargeId: z.string().min(1),
      targetChargeId: z.string().min(1),
      amountCents: centsSchema,
    }));
    if (!parsed.ok) return parsed.response;
    const result = await applyRentalCredit(session.organizationId, session, {
      ...parsed.data,
      idempotencyKey: requireIdempotencyKey(req),
      requestHash: requestHash(parsed.data),
    });
    return Response.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    return rentalErrorResponse(error);
  }
});

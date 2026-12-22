import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { businessDateSchema, centsSchema, requestHash, requireIdempotencyKey } from "@/server/rentas/domain";
import { rentalErrorResponse } from "@/server/rentas/http";
import { changeContractRentWithProration } from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const POST = withPermission("rentas", "edit",async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  try {
    if (normalizarRol(session.role) !== "administrador") {
      return apiError(403, "forbidden", "Solo administrador puede ajustar rentas");
    }
    const { id } = await ctx.params;
    const parsed = await parseBody(req, z.object({
      newMonthlyCents: centsSchema,
      effectiveDate: businessDateSchema,
    }));
    if (!parsed.ok) return parsed.response;
    const result = await changeContractRentWithProration(session.organizationId, session, id, {
      ...parsed.data,
      effectiveDate: new Date(`${parsed.data.effectiveDate}T00:00:00.000Z`),
      idempotencyKey: requireIdempotencyKey(req),
      requestHash: requestHash(parsed.data),
    });
    return Response.json(result);
  } catch (error) {
    return rentalErrorResponse(error);
  }
});

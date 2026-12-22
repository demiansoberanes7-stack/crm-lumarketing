import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { businessDateSchema, requestHash, requireIdempotencyKey } from "@/server/rentas/domain";
import { rentalErrorResponse } from "@/server/rentas/http";
import { terminateRentalContract } from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const POST = withPermission("rentas", "edit",async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  try {
    if (normalizarRol(session.role) !== "administrador") {
      return apiError(403, "forbidden", "Solo administrador puede terminar contratos");
    }
    const { id } = await ctx.params;
    const parsed = await parseBody(req, z.object({
      terminatedOn: businessDateSchema,
      reason: z.string().trim().min(1).max(500),
    }));
    if (!parsed.ok) return parsed.response;
    const result = await terminateRentalContract(session.organizationId, session, id, {
      ...parsed.data,
      terminatedOn: new Date(`${parsed.data.terminatedOn}T00:00:00.000Z`),
      idempotencyKey: requireIdempotencyKey(req),
      requestHash: requestHash(parsed.data),
    });
    return Response.json(result);
  } catch (error) {
    return rentalErrorResponse(error);
  }
});

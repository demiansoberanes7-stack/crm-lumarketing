import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { businessDateSchema, centsSchema, nonNegativeCentsSchema, requestHash, requireIdempotencyKey } from "@/server/rentas/domain";
import { rentalErrorResponse } from "@/server/rentas/http";
import { renewRentalContract } from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const POST = withPermission("rentas", "edit",async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  try {
    if (normalizarRol(session.role) !== "administrador") {
      return apiError(403, "forbidden", "Solo administrador puede renovar contratos");
    }
    const { id } = await ctx.params;
    const parsed = await parseBody(req, z.object({
      endDate: businessDateSchema,
      monthlyRentCents: centsSchema.optional(),
      depositCents: nonNegativeCentsSchema.optional(),
      paymentDay: z.number().int().min(1).max(31).optional(),
      advisorUserId: z.string().nullable().optional(),
      notes: z.string().max(2000).nullable().optional(),
    }));
    if (!parsed.ok) return parsed.response;
    const result = await renewRentalContract(session.organizationId, session, id, {
      ...parsed.data,
      endDate: new Date(`${parsed.data.endDate}T00:00:00.000Z`),
      idempotencyKey: requireIdempotencyKey(req),
      requestHash: requestHash(parsed.data),
    });
    return Response.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    return rentalErrorResponse(error);
  }
});

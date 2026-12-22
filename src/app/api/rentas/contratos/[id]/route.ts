import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { requestHash, requireIdempotencyKey } from "@/server/rentas/domain";
import { rentalErrorResponse } from "@/server/rentas/http";
import { getRentalContractDetail, updateRentalContract } from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const GET = withPermission("rentas", "view",async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  try {
    if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
    const { id } = await ctx.params;
    return Response.json(await getRentalContractDetail(session.organizationId, session, id));
  } catch (error) {
    return rentalErrorResponse(error);
  }
});

export const PATCH = withPermission("rentas", "edit",async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  try {
    if (normalizarRol(session.role) !== "administrador") {
      return apiError(403, "forbidden", "Solo administrador puede editar contratos");
    }
    const { id } = await ctx.params;
    const parsed = await parseBody(req, z.object({
      tenantName: z.string().trim().min(1).max(255).optional(),
      tenantPhone: z.string().max(50).nullable().optional(),
      tenantEmail: z.string().email().nullable().optional(),
      tenantContactId: z.string().nullable().optional(),
      advisorUserId: z.string().nullable().optional(),
      paymentDay: z.number().int().min(1).max(31).optional(),
      notes: z.string().max(2000).nullable().optional(),
    }).refine((value) => Object.keys(value).length > 0, "Envía al menos un cambio"));
    if (!parsed.ok) return parsed.response;
    const result = await updateRentalContract(session.organizationId, session, id, {
      ...parsed.data,
      idempotencyKey: requireIdempotencyKey(req),
      requestHash: requestHash(parsed.data),
    });
    return Response.json(result);
  } catch (error) {
    return rentalErrorResponse(error);
  }
});

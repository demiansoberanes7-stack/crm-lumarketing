import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { businessDateSchema, centsSchema, nonNegativeCentsSchema, requestHash, requireIdempotencyKey } from "@/server/rentas/domain";
import { rentalErrorResponse } from "@/server/rentas/http";
import {
  createRentalContract,
  listRentalCharges,
  listRentalContracts,
  listRentalPayments,
} from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const GET = withPermission("rentas", "view",async (session) => {
  try {
    if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
    const [contracts, charges, payments] = await Promise.all([
      listRentalContracts(session.organizationId, session),
      listRentalCharges(session.organizationId, session),
      listRentalPayments(session.organizationId, session),
    ]);
    return Response.json({ contracts, charges, payments });
  } catch (error) {
    return rentalErrorResponse(error);
  }
});

export const POST = withPermission("rentas", "create",async (session, req: Request) => {
  try {
    if (normalizarRol(session.role) !== "administrador") {
      return apiError(403, "forbidden", "Solo administrador puede crear contratos de renta");
    }
    const parsed = await parseBody(req, z.object({
      propertyId: z.string().min(1),
      listingId: z.string().nullable().optional(),
      tenantContactId: z.string().nullable().optional(),
      tenantName: z.string().trim().min(1).max(255),
      tenantPhone: z.string().max(50).nullable().optional(),
      tenantEmail: z.string().email().nullable().optional(),
      advisorUserId: z.string().nullable().optional(),
      monthlyRentCents: centsSchema,
      depositCents: nonNegativeCentsSchema.optional(),
      currency: z.enum(["MXN", "USD"]).default("MXN"),
      paymentDay: z.number().int().min(1).max(31).default(1),
      startDate: businessDateSchema,
      endDate: businessDateSchema,
      notes: z.string().max(2000).nullable().optional(),
      activateListing: z.boolean().optional(),
    }));
    if (!parsed.ok) return parsed.response;
    const idempotencyKey = requireIdempotencyKey(req);
    const result = await createRentalContract(session.organizationId, session, {
      ...parsed.data,
      advisorUserId: parsed.data.advisorUserId || undefined,
      startDate: new Date(`${parsed.data.startDate}T00:00:00.000Z`),
      endDate: new Date(`${parsed.data.endDate}T00:00:00.000Z`),
      idempotencyKey,
      requestHash: requestHash(parsed.data),
    });
    return Response.json({ ok: true, ...result }, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    return rentalErrorResponse(error);
  }
});

import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import {
  createRentalContract,
  listRentalCharges,
  listRentalContracts,
} from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
  const [contracts, charges] = await Promise.all([
    listRentalContracts(session.organizationId, session),
    listRentalCharges(session.organizationId, session),
  ]);
  return Response.json({ contracts, charges });
});

export const POST = withAuth(async (session, req: Request) => {
  if (normalizarRol(session.role) !== "administrador") {
    return apiError(403, "forbidden", "Solo administrador puede crear contratos de renta");
  }
  const parsed = await parseBody(
    req,
    z.object({
      propertyId: z.string().min(1),
      listingId: z.string().nullable().optional(),
      tenantContactId: z.string().nullable().optional(),
      tenantName: z.string().trim().min(1).max(255),
      tenantPhone: z.string().max(50).nullable().optional(),
      tenantEmail: z.string().email().nullable().optional(),
      advisorUserId: z.string().nullable().optional(),
      monthlyRentCents: z.number().int().nonnegative(),
      depositCents: z.number().int().nonnegative().optional(),
      currency: z.enum(["MXN", "USD"]).default("MXN"),
      paymentDay: z.number().int().min(1).max(31).default(1),
      startDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
      endDate: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
      notes: z.string().max(2000).nullable().optional(),
      activateListing: z.boolean().optional(),
    })
  );
  if (!parsed.ok) return parsed.response;

  const result = await createRentalContract(session.organizationId, session.userId, {
    ...parsed.data,
    startDate: new Date(parsed.data.startDate),
    endDate: new Date(parsed.data.endDate),
  });
  return Response.json({ ok: true, ...result }, { status: 201 });
});

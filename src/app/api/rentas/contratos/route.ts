import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import {
  createRentalContract,
  listRentalCharges,
  listRentalContracts,
  rentalSummary,
} from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  const [contracts, charges] = await Promise.all([
    listRentalContracts(session.organizationId),
    listRentalCharges(session.organizationId),
  ]);
  const resumen = await rentalSummary(session.organizationId, charges);
  return Response.json({ contracts, charges, resumen });
});

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD");

const postSchema = z.object({
  inventoryId: z.string().nullable().optional(),
  contactId: z.string().nullable().optional(),
  tenantName: z.string().min(1).max(255),
  monthlyRent: z.number().int().positive(),
  deposit: z.number().int().min(0).default(0),
  currency: z.string().min(3).max(10).default("MXN"),
  startDate: fecha,
  endDate: fecha,
  paymentDay: z.number().int().min(1).max(31).default(1),
  notes: z.string().max(2000).nullable().optional(),
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  try {
    const { id } = await createRentalContract({
      organizationId: session.organizationId,
      actorUserId: session.userId,
      ...body.data,
    });
    return Response.json({ ok: true, id }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: { code: "invalid_contract", message: error instanceof Error ? error.message : "No se pudo crear el contrato" } },
      { status: 422 }
    );
  }
});

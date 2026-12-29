import { publicMessage } from "@/lib/public-error";
import { partyError } from "@/server/party";
import { advisorId } from "@/server/auth/advisor-scope";
import { z } from "zod";
import { CURRENCIES } from "@/lib/money";
import { parseBody, withAuth } from "@/lib/api";
import { zonedDateInput } from "@/lib/dates";
import { getBusinessSettings } from "@/server/business-settings";
import {
  createRentalContract,
  listReceivableCharges,
  listRentalContracts,
  rentalSummary,
} from "@/server/rentas/service";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  const [contracts, charges, business] = await Promise.all([
    listRentalContracts(session.organizationId, advisorId(session)),
    listReceivableCharges(session.organizationId, advisorId(session)),
    getBusinessSettings(session.organizationId),
  ]);
  const resumen = await rentalSummary(session.organizationId, charges, advisorId(session));
  return Response.json({ contracts, charges, resumen, today: zonedDateInput(new Date(), business.timezone) });
});

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD");

const postSchema = z.object({
  inventoryId: z.string().nullable().optional(),
  contactId: z.string().nullable().optional(),
  supplierId: z.string().nullable().optional(),
  tenantName: z.string().min(1).max(255),
  monthlyRent: z.number().int().positive(),
  deposit: z.number().int().min(0).default(0),
  currency: z.enum(CURRENCIES).default("MXN"),
  startDate: fecha,
  endDate: fecha,
  paymentDay: z.number().int().min(1).max(31).default(1),
  notes: z.string().max(2000).nullable().optional(),
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  const invalid = await partyError(session, body.data);
  if (invalid) return invalid;
  try {
    const { id } = await createRentalContract({
      organizationId: session.organizationId,
      actorUserId: session.userId,
      ...body.data,
      ...(advisorId(session) ? { assignedUserId: session.userId } : {}),
    });
    return Response.json({ ok: true, id }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: { code: "invalid_contract", message: publicMessage(error, "No se pudo crear el contrato") } },
      { status: 422 }
    );
  }
});

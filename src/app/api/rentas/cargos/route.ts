import { advisorId, canAccess, contactExists } from "@/server/auth/advisor-scope";
import { z } from "zod";
import { CURRENCIES } from "@/lib/money";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { partyError } from "@/server/party";
import { createRentalCharge } from "@/server/rentas/service";

export const dynamic = "force-dynamic";

const schema = z.object({
  contractId: z.string().nullable().optional(),
  contactId: z.string().nullable().optional(),
  supplierId: z.string().nullable().optional(),
  concept: z.string().trim().min(1).max(255),
  amount: z.number().int().positive(),
  currency: z.enum(CURRENCIES).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD"),
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  const tooLong = textOverLimit([
    { label: "El concepto", value: body.data.concept, max: PDF_TEXT_LIMITS.financeConcept },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);
  const invalid = await partyError(session, body.data);
  if (invalid) return invalid;
  if (advisorId(session)) {
    const { contractId, contactId, supplierId } = body.data;
    // Un cobro suelto a un proveedor no tiene responsable: el asesor no volvería a verlo.
    if (supplierId && !contractId) return apiError(422, "supplier_charge", "Para un proveedor elige «Cada mes», o pide a administración que registre el cobro único.");
    const allowed = contractId
      ? await canAccess(session, "rental", contractId)
      : Boolean(contactId) && await contactExists(session, contactId!);
    if (!allowed) return apiError(404, "not_found", "Elige un crédito o un cliente que tengas asignado.");
  }
  const created = await createRentalCharge({
    organizationId: session.organizationId,
    contractId: body.data.contractId ?? null,
    contactId: body.data.contactId ?? null,
    supplierId: body.data.supplierId ?? null,
    concept: body.data.concept,
    totalAmount: body.data.amount,
    currency: body.data.currency,
    dueDate: new Date(`${body.data.dueDate}T12:00:00.000Z`),
  });
  if (!created.ok) return apiError(404, created.code, created.code === "contact_not_found" ? "Cliente o prospecto no encontrado" : "Contrato no encontrado");
  return Response.json({ ok: true, id: created.id }, { status: 201 });
});

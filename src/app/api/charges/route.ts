import { publicMessage } from "@/lib/public-error";
import { z } from "zod";
import { CURRENCIES } from "@/lib/money";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { parseBody, withPermission, apiError } from "@/lib/api";
import { canManageTeam } from "@/lib/auth/team-roles";
import { partyError } from "@/server/party";
import { createPayment, deletePayment, getAccountsReceivable } from "@/server/finances/service";

export const dynamic = "force-dynamic";

/** GET — cuentas por cobrar */
export const GET = withPermission("charges:access", async (session) => {
  const charges = await getAccountsReceivable(session.organizationId);
  return Response.json({ charges });
});

const postSchema = z.object({
  chargeId: z.string().optional(),
  contactId: z.string().nullable().optional(),
  supplierId: z.string().nullable().optional(),
  monto: z.number().int().positive(),
  currency: z.enum(CURRENCIES).optional(),
  metodo: z.string().min(1),
  referencia: z.string().nullable().optional(),
  comprobanteUrl: z.string().nullable().optional(),
  notas: z.string().nullable().optional(),
  fecha: z.string().datetime().optional(),
  requestId: z.string().uuid().optional(),
});

/** POST — registrar pago (ingreso) */
export const POST = withPermission("charges:access", async (session, req: Request) => {
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  const tooLong = textOverLimit([
    { label: "La referencia", value: body.data.referencia, max: PDF_TEXT_LIMITS.financeReference },
    { label: "Notas", value: body.data.notas, max: PDF_TEXT_LIMITS.financeNotes },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);

  const invalid = await partyError(session, body.data);
  if (invalid) return invalid;

  try {
  const id = await createPayment(
    session.organizationId,
    {
      chargeId: body.data.chargeId,
      requestId: body.data.requestId,
      contactId: body.data.contactId ?? undefined,
      supplierId: body.data.supplierId ?? undefined,
      monto: body.data.monto,
      currency: body.data.currency,
      metodo: body.data.metodo,
      referencia: body.data.referencia ?? undefined,
      comprobanteUrl: body.data.comprobanteUrl ?? undefined,
      notas: body.data.notas ?? undefined,
      fecha: body.data.fecha ? new Date(body.data.fecha) : undefined,
    },
    session.userId
  );

  return Response.json({ ok: true, paymentId: id }, { status: 201 });
  } catch (e) { return apiError(422, "payment_failed", publicMessage(e, "No se pudo registrar el pago")); }
});

/** DELETE — remove a payment and recalculate the linked receivable for admins. */
export const DELETE = withPermission("charges:access", async (session, req: Request) => {
  if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración puede eliminar pagos.");
  const paymentId = new URL(req.url).searchParams.get("id")?.trim();
  if (!paymentId) return apiError(422, "missing_payment_id", "Indica el pago que quieres eliminar.");
  const result = await deletePayment(session.organizationId, paymentId);
  if (!result.ok) return apiError(404, result.code, result.message);
  return Response.json({ ok: true });
});

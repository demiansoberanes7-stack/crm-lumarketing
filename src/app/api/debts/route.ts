import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { zonedDateInput } from "@/lib/dates";
import { getBusinessSettings } from "@/server/business-settings";
import { createDebt, DEBT_FREQUENCIES, listDebts } from "@/server/finances/debts";
import { memberError } from "@/server/party";

export const dynamic = "force-dynamic";

export const GET = withPermission("finances:access", async (session, req: Request) => {
  const url = new URL(req.url);
  const [debts, { timezone }] = await Promise.all([listDebts(session.organizationId, {
    status: url.searchParams.get("status") ?? undefined,
    creditor: url.searchParams.get("creditor") ?? undefined,
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
    frequency: url.searchParams.get("frequency") ?? undefined,
  }), getBusinessSettings(session.organizationId)]);
  return Response.json({ debts, today: zonedDateInput(new Date(), timezone) });
});

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();
const positiveInt = z.number().int().positive();

const createSchema = z.object({
  concept: z.string().trim().min(1).max(255),
  creditor: z.string().trim().min(1).max(255),
  originalAmount: positiveInt,
  currency: z.string().length(3).default("MXN"),
  paymentAmount: positiveInt,
  startDate: dateOnly,
  nextPaymentDate: dateOnly,
  dueDate: dateOnly,
  frequency: z.enum(DEBT_FREQUENCIES).default("monthly"),
  customInterval: z.number().int().min(1).max(365).nullable().optional(),
  customIntervalUnit: z.enum(["days", "weeks", "months"]).nullable().optional(),
  totalPayments: z.number().int().min(1).max(1200).nullable().optional(),
  indefinite: z.boolean().default(false),
  paymentDay: z.number().int().min(1).max(31).nullable().optional(),
  responsibleUserId: z.string().min(1).max(255).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
});

export const POST = withPermission("finances:access", async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const invalid = await memberError(session, body.data.responsibleUserId);
  if (invalid) return invalid;
  if (body.data.paymentAmount > body.data.originalAmount) {
    return apiError(422, "invalid_payment_amount", "El abono no puede superar el importe original.");
  }
  if (body.data.frequency === "custom" && !body.data.customInterval) {
    return apiError(422, "invalid_frequency", "Define el intervalo de la frecuencia personalizada.");
  }
  const id = await createDebt({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    ...body.data,
  });
  return Response.json({ debt: { id } }, { status: 201 });
});

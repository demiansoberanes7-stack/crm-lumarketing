import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { DEBT_FREQUENCIES, DEBT_STATUSES } from "@/server/finances/debts";
import { memberError } from "@/server/party";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();

const patchSchema = z.object({
  concept: z.string().trim().min(1).max(255).optional(),
  creditor: z.string().trim().min(1).max(255).optional(),
  currency: z.string().length(3).optional(),
  paymentAmount: z.number().int().positive().optional(),
  startDate: dateOnly,
  nextPaymentDate: dateOnly,
  dueDate: dateOnly,
  frequency: z.enum(DEBT_FREQUENCIES).optional(),
  customInterval: z.number().int().min(1).max(365).nullable().optional(),
  customIntervalUnit: z.enum(["days", "weeks", "months"]).nullable().optional(),
  totalPayments: z.number().int().min(1).max(1200).nullable().optional(),
  indefinite: z.boolean().optional(),
  paymentDay: z.number().int().min(1).max(31).nullable().optional(),
  responsibleUserId: z.string().min(1).max(255).nullable().optional(),
  status: z.enum(DEBT_STATUSES).optional(),
  notes: z.string().max(4000).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, "Incluye al menos un campo.");

export const PATCH = withPermission("finances:access", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const invalid = await memberError(session, body.data.responsibleUserId);
  if (invalid) return invalid;
  const [updated] = await getDb().update(schema.companyDebt)
    .set({ ...body.data, updatedAt: new Date() })
    .where(scoped(schema.companyDebt.organizationId, session.organizationId, eq(schema.companyDebt.id, id)))
    .returning({ id: schema.companyDebt.id });
  if (!updated) return apiError(404, "not_found", "Deuda no encontrada.");
  return Response.json({ ok: true });
});

export const DELETE = withPermission("finances:access", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const [deleted] = await getDb().delete(schema.companyDebt)
    .where(and(scoped(schema.companyDebt.organizationId, session.organizationId), eq(schema.companyDebt.id, id)))
    .returning({ id: schema.companyDebt.id });
  if (!deleted) return apiError(404, "not_found", "Deuda no encontrada.");
  return Response.json({ ok: true });
});

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

const amount = z.number().int().min(0).max(100_000_000_000);
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "La fecha objetivo no es válida.")
  .nullable();

export const PATCH = withPermission("finances:access", async (session, req: Request, { params }) => {
  const { id } = await params;
  const body = await parseBody(req, z.object({
    name: z.string().trim().min(1).max(120).optional(),
    targetAmount: amount.optional(),
    currentAmount: amount.optional(),
    targetDate: dateOnly.optional(),
  }).refine((value) => Object.keys(value).length > 0, "Incluye al menos un campo para actualizar."));
  if (!body.ok) return body.response;

  const db = getDb();
  const [current] = await db.select({
    targetAmount: schema.financialGoal.targetAmount,
    currentAmount: schema.financialGoal.currentAmount,
  })
    .from(schema.financialGoal)
    .where(scoped(schema.financialGoal.organizationId, session.organizationId, eq(schema.financialGoal.id, id)))
    .limit(1);
  if (!current) return apiError(404, "goal_not_found", "Meta financiera no encontrada.");
  const nextTarget = body.data.targetAmount ?? current.targetAmount;
  if ((body.data.currentAmount ?? current.currentAmount) > nextTarget) {
    return apiError(422, "invalid_progress", "El avance no puede superar la meta.");
  }
  const [goal] = await db.update(schema.financialGoal)
    .set({
      ...body.data,
      ...(body.data.targetDate !== undefined ? { targetDate: body.data.targetDate } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(schema.financialGoal.id, id), eq(schema.financialGoal.organizationId, session.organizationId)))
    .returning();
  return Response.json({ goal });
});

export const DELETE = withPermission("finances:access", async (session, _req: Request, { params }) => {
  const { id } = await params;
  const [deleted] = await getDb().delete(schema.financialGoal)
    .where(scoped(schema.financialGoal.organizationId, session.organizationId, eq(schema.financialGoal.id, id)))
    .returning({ id: schema.financialGoal.id });
  if (!deleted) return apiError(404, "goal_not_found", "Meta financiera no encontrada.");
  return Response.json({ ok: true });
});

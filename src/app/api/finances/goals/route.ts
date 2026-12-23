import { asc } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "La fecha objetivo no es válida.")
  .nullable().optional();
const amount = z.number().int().min(0).max(100_000_000_000);

export const GET = withPermission("finances:access", async (session) => {
  const goals = await getDb()
    .select()
    .from(schema.financialGoal)
    .where(scoped(schema.financialGoal.organizationId, session.organizationId))
    .orderBy(asc(schema.financialGoal.targetDate), asc(schema.financialGoal.createdAt));
  return Response.json({ goals });
});

export const POST = withPermission("finances:access", async (session, req: Request) => {
  const body = await parseBody(req, z.object({
    name: z.string().trim().min(1).max(120),
    targetAmount: amount.refine((value) => value > 0, "La meta debe ser mayor que cero"),
    currentAmount: amount.default(0),
    targetDate: dateOnly,
  }));
  if (!body.ok) return body.response;
  if (body.data.currentAmount > body.data.targetAmount) {
    return apiError(422, "invalid_progress", "El avance no puede superar la meta inicial.");
  }
  const id = newId("financialGoal");
  const [goal] = await getDb().insert(schema.financialGoal).values({
    id,
    organizationId: session.organizationId,
    createdBy: session.userId,
    name: body.data.name,
    targetAmount: body.data.targetAmount,
    currentAmount: body.data.currentAmount,
    targetDate: body.data.targetDate ?? null,
  }).returning();
  return Response.json({ goal }, { status: 201 });
});

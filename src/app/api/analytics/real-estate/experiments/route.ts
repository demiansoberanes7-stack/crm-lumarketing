import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  action: z.literal("create"),
  name: z.string().trim().min(3).max(120),
  metric: z.string().trim().min(2).max(60),
  variants: z.array(z.object({
    label: z.string().trim().min(1).max(80),
    config: z.record(z.string(), z.unknown()).default({}),
    isControl: z.boolean().default(false),
  })).min(2).max(8).refine((variants) => variants.filter((item) => item.isControl).length === 1, {
    message: "Define exactamente una variante de control",
  }),
});

const assignSchema = z.object({
  action: z.literal("assign"),
  experimentId: z.string().min(1),
  variantId: z.string().min(1),
  entityType: z.string().trim().min(1).max(40),
  entityId: z.string().trim().min(1).max(255),
});

const outcomeSchema = z.object({
  action: z.literal("record_outcome"),
  experimentId: z.string().min(1),
  variantId: z.string().min(1),
  entityType: z.string().trim().min(1).max(40),
  entityId: z.string().trim().min(1).max(255),
  outcome: z.boolean(),
  outcomeCents: z.number().int().nullable().optional(),
});

const bodySchema = z.discriminatedUnion("action", [createSchema, assignSchema, outcomeSchema]);
type ExperimentBody = z.infer<typeof createSchema> | z.infer<typeof assignSchema> | z.infer<typeof outcomeSchema>;

/** Registro auditable: la variante asignada es inmutable; el resultado se añade aparte. */
export const POST = withPermission("contacts:write", async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const db = getDb();
  const data = body.data as ExperimentBody;

  if (data.action === "create") {
    const experimentId = newId("analyticsExperiment");
    const variants = await db.transaction(async (tx) => {
      await tx.insert(schema.analyticsExperiment).values({
        id: experimentId,
        organizationId: session.organizationId,
        name: data.name,
        metric: data.metric,
        createdBy: session.userId,
      });
      return tx.insert(schema.analyticsExperimentVariant).values(data.variants.map((variant) => ({
        id: newId("analyticsExperimentVariant"),
        organizationId: session.organizationId,
        experimentId,
        label: variant.label,
        config: variant.config,
        isControl: variant.isControl,
      }))).returning({ id: schema.analyticsExperimentVariant.id, label: schema.analyticsExperimentVariant.label, isControl: schema.analyticsExperimentVariant.isControl });
    });
    return Response.json({ ok: true, experimentId, variants }, { status: 201 });
  }

  const [experiment] = await db.select({ id: schema.analyticsExperiment.id })
    .from(schema.analyticsExperiment)
    .where(and(
      scoped(schema.analyticsExperiment.organizationId, session.organizationId),
      eq(schema.analyticsExperiment.id, data.experimentId)
    ))
    .limit(1);
  if (!experiment) return apiError(404, "experiment_not_found", "Experimento no encontrado en esta organización");

  if (data.action === "assign") {
    const [variant] = await db.select({ id: schema.analyticsExperimentVariant.id })
      .from(schema.analyticsExperimentVariant)
      .where(and(
        scoped(schema.analyticsExperimentVariant.organizationId, session.organizationId),
        eq(schema.analyticsExperimentVariant.id, data.variantId),
        eq(schema.analyticsExperimentVariant.experimentId, data.experimentId)
      ))
      .limit(1);
    if (!variant) return apiError(404, "variant_not_found", "Variante no encontrada en esta organización");
    const [inserted] = await db.insert(schema.analyticsExperimentAssignment).values({
      id: newId("analyticsExperimentAssignment"),
      organizationId: session.organizationId,
      experimentId: data.experimentId,
      variantId: data.variantId,
      entityType: data.entityType,
      entityId: data.entityId,
    }).onConflictDoNothing().returning({ id: schema.analyticsExperimentAssignment.id });
    return inserted
      ? Response.json({ ok: true, assigned: true }, { status: 201 })
      : apiError(409, "already_assigned", "Esta entidad ya tiene una variante asignada en el experimento");
  }

  const updated = await db.update(schema.analyticsExperimentAssignment).set({
    outcome: data.outcome,
    outcomeCents: data.outcomeCents ?? null,
    recordedAt: new Date(),
  }).where(and(
    scoped(schema.analyticsExperimentAssignment.organizationId, session.organizationId),
    eq(schema.analyticsExperimentAssignment.experimentId, data.experimentId),
    eq(schema.analyticsExperimentAssignment.variantId, data.variantId),
    eq(schema.analyticsExperimentAssignment.entityType, data.entityType),
    eq(schema.analyticsExperimentAssignment.entityId, data.entityId)
  )).returning({ id: schema.analyticsExperimentAssignment.id });
  if (!updated.length) return apiError(404, "assignment_not_found", "Asignación experimental no encontrada");
  return Response.json({ ok: true, recorded: true });
});

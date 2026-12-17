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
  })).min(2),
});

const assignSchema = z.object({
  action: z.literal("assign"),
  experimentId: z.string().min(1),
  variantId: z.string().min(1),
  entityType: z.string().trim().min(1).max(40),
  entityId: z.string().trim().min(1).max(255),
  outcome: z.boolean().nullable().optional(),
  outcomeCents: z.number().int().nullable().optional(),
});

const bodySchema = z.discriminatedUnion("action", [createSchema, assignSchema]);
type ExperimentBody = z.infer<typeof createSchema> | z.infer<typeof assignSchema>;

/** Registra variantes y resultados. Nunca interpreta una muestra pequeña como conclusión. */
export const POST = withPermission("contacts:write", async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const db = getDb();
  const data = body.data as ExperimentBody;

  if (data.action === "create") {
    const experimentId = newId("analyticsExperiment");
    await db.transaction(async (tx) => {
      await tx.insert(schema.analyticsExperiment).values({
        id: experimentId,
        organizationId: session.organizationId,
        name: data.name,
        metric: data.metric,
        createdBy: session.userId,
      });
      await tx.insert(schema.analyticsExperimentVariant).values(data.variants.map((variant) => ({
        id: newId("analyticsExperimentVariant"),
        organizationId: session.organizationId,
        experimentId,
        label: variant.label,
        config: variant.config,
        isControl: variant.isControl,
      })));
    });
    return Response.json({ ok: true, experimentId }, { status: 201 });
  }

  const [variant] = await db.select({ id: schema.analyticsExperimentVariant.id })
    .from(schema.analyticsExperimentVariant)
    .where(and(
      scoped(schema.analyticsExperimentVariant.organizationId, session.organizationId),
      eq(schema.analyticsExperimentVariant.id, data.variantId),
      eq(schema.analyticsExperimentVariant.experimentId, data.experimentId)
    ))
    .limit(1);
  if (!variant) return apiError(404, "variant_not_found", "Variante no encontrada en esta organización");

  await db.delete(schema.analyticsExperimentAssignment).where(and(
    scoped(schema.analyticsExperimentAssignment.organizationId, session.organizationId),
    eq(schema.analyticsExperimentAssignment.experimentId, data.experimentId),
    eq(schema.analyticsExperimentAssignment.entityType, data.entityType),
    eq(schema.analyticsExperimentAssignment.entityId, data.entityId)
  ));
  await db.insert(schema.analyticsExperimentAssignment).values({
    id: newId("analyticsExperimentAssignment"),
    organizationId: session.organizationId,
    experimentId: data.experimentId,
    variantId: data.variantId,
    entityType: data.entityType,
    entityId: data.entityId,
    outcome: data.outcome ?? null,
    outcomeCents: data.outcomeCents ?? null,
    recordedAt: data.outcome == null ? null : new Date(),
  });
  return Response.json({ ok: true });
});

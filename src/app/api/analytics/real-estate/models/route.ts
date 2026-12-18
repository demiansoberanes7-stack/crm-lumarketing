import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("register_version"),
    name: z.string().trim().min(2).max(80),
    version: z.string().trim().min(1).max(40),
    trainedAt: z.string().datetime().nullable().optional(),
    metrics: z.record(z.string(), z.unknown()).default({}),
    notes: z.string().max(2000).nullable().optional(),
    status: z.enum(["activo", "evaluacion", "archivado"]).default("activo"),
  }),
  z.object({
    action: z.literal("log_prediction"),
    modelVersionId: z.string().min(1),
    entityType: z.string().trim().min(1).max(40),
    entityId: z.string().trim().min(1).max(255),
    probability: z.number().min(0).max(1),
  }),
  z.object({
    action: z.literal("log_predictions"),
    modelVersionId: z.string().min(1),
    predictions: z.array(z.object({
      entityType: z.string().trim().min(1).max(40),
      entityId: z.string().trim().min(1).max(255),
      probability: z.number().min(0).max(1),
    })).min(1).max(100),
  }),
  z.object({
    action: z.literal("record_outcome"),
    modelVersionId: z.string().min(1),
    entityType: z.string().trim().min(1).max(40),
    entityId: z.string().trim().min(1).max(255),
    outcome: z.boolean(),
    outcomeCents: z.number().int().nullable().optional(),
  }),
]);
type ModelAction = z.infer<typeof bodySchema>;

/** Operación administrativa del registro de modelos y sus resultados reales. */
export const POST = withPermission("settings:write", async (session, req: Request) => {
  const parsed = await parseBody(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  const data = parsed.data as ModelAction;
  const db = getDb();

  if (data.action === "register_version") {
    const id = newId("analyticsModelVersion");
    const created = await db.transaction(async (tx) => {
      const [existing] = await tx.select({ id: schema.analyticsModelVersion.id })
        .from(schema.analyticsModelVersion)
        .where(and(
          scoped(schema.analyticsModelVersion.organizationId, session.organizationId),
          eq(schema.analyticsModelVersion.name, data.name),
          eq(schema.analyticsModelVersion.version, data.version)
        ))
        .limit(1);
      if (existing) return false;
      if (data.status === "activo") {
        await tx.update(schema.analyticsModelVersion).set({ status: "archivado" })
          .where(and(
            scoped(schema.analyticsModelVersion.organizationId, session.organizationId),
            eq(schema.analyticsModelVersion.name, data.name),
            eq(schema.analyticsModelVersion.status, "activo")
          ));
      }
      await tx.insert(schema.analyticsModelVersion).values({
        id,
        organizationId: session.organizationId,
        name: data.name,
        version: data.version,
        trainedAt: data.trainedAt ? new Date(data.trainedAt) : null,
        metrics: data.metrics,
        notes: data.notes ?? null,
        status: data.status,
      });
      return true;
    });
    if (!created) return apiError(409, "model_version_exists", "Esa versión ya está registrada");
    return Response.json({ ok: true, modelVersionId: id }, { status: 201 });
  }

  const [model] = await db.select({ id: schema.analyticsModelVersion.id })
    .from(schema.analyticsModelVersion)
    .where(and(
      scoped(schema.analyticsModelVersion.organizationId, session.organizationId),
      eq(schema.analyticsModelVersion.id, data.modelVersionId)
    ))
    .limit(1);
  if (!model) return apiError(404, "model_not_found", "Versión de modelo no encontrada");

  if (data.action === "log_prediction") {
    const [inserted] = await db.insert(schema.analyticsPredictionLog).values({
      id: newId("analyticsPredictionLog"),
      organizationId: session.organizationId,
      modelVersionId: data.modelVersionId,
      entityType: data.entityType,
      entityId: data.entityId,
      predictedProbability: String(data.probability),
    }).onConflictDoNothing().returning({ id: schema.analyticsPredictionLog.id });
    return Response.json({ ok: true, recorded: Boolean(inserted) }, { status: inserted ? 201 : 200 });
  }

  if (data.action === "log_predictions") {
    const inserted = await db.insert(schema.analyticsPredictionLog).values(data.predictions.map((prediction) => ({
      id: newId("analyticsPredictionLog"),
      organizationId: session.organizationId,
      modelVersionId: data.modelVersionId,
      entityType: prediction.entityType,
      entityId: prediction.entityId,
      predictedProbability: String(prediction.probability),
    }))).onConflictDoNothing().returning({ id: schema.analyticsPredictionLog.id });
    return Response.json({ ok: true, recorded: inserted.length, requested: data.predictions.length });
  }

  const updated = await db.update(schema.analyticsPredictionLog).set({
    outcome: data.outcome,
    outcomeCents: data.outcomeCents ?? null,
    recordedAt: new Date(),
  }).where(and(
    scoped(schema.analyticsPredictionLog.organizationId, session.organizationId),
    eq(schema.analyticsPredictionLog.modelVersionId, data.modelVersionId),
    eq(schema.analyticsPredictionLog.entityType, data.entityType),
    eq(schema.analyticsPredictionLog.entityId, data.entityId)
  )).returning({ id: schema.analyticsPredictionLog.id });
  if (!updated.length) return apiError(404, "prediction_not_found", "Predicción no encontrada");
  return Response.json({ ok: true, recorded: true });
});

import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getVisiblePipeline } from "@/modules/leads/public";
import { authorizeManagerRole } from "@/lib/auth/resource-access";

export const dynamic = "force-dynamic";

const schemaBody = z.object({
  pipeline: z.string().min(1),
  ids: z.array(z.string().min(1)).min(1),
});

export const POST = withAuth(async (session, req: Request) => {
  const stageAccess = authorizeManagerRole(session.role, "Solo administración puede configurar etapas.");
  if (!stageAccess.allowed) {
    return apiError(403, "forbidden", stageAccess.message);
  }
  const body = await parseBody(req, schemaBody);
  if (!body.ok) return body.response;

  const pipeline = await getVisiblePipeline(
    session.organizationId,
    session.userId,
    session.role,
    body.data.pipeline
  );
  if (!pipeline) return apiError(404, "pipeline_not_found", "Pipeline no encontrado");

  const db = getDb();
  const stages = await db
    .select({ id: schema.pipelineStage.id })
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        session.organizationId,
        eq(schema.pipelineStage.pipeline, pipeline.key)
      )
    );
  const known = new Set(stages.map((stage) => stage.id));
  const requested = body.data.ids;
  if (requested.length !== known.size || requested.some((id) => !known.has(id))) {
    return apiError(
      422,
      "invalid_order",
      "El orden debe incluir exactamente todas las etapas de este pipeline"
    );
  }

  await db.transaction(async (tx) => {
    for (const [position, id] of requested.entries()) {
      await tx
        .update(schema.pipelineStage)
        .set({ position })
        .where(
          scoped(
            schema.pipelineStage.organizationId,
            session.organizationId,
            eq(schema.pipelineStage.id, id)
          )
        );
    }
  });

  const ordered = await db
    .select()
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        session.organizationId,
        eq(schema.pipelineStage.pipeline, pipeline.key),
        inArray(schema.pipelineStage.id, requested)
      )
    )
    .orderBy(asc(schema.pipelineStage.position), asc(schema.pipelineStage.id));
  return Response.json({ pipeline: pipeline.key, stages: ordered });
});

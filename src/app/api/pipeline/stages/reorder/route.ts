import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

const schemaBody = z.object({
  ids: z.array(z.string().min(1)).min(1),
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, schemaBody);
  if (!body.ok) return body.response;

  const db = getDb();
  const stages = await db
    .select({ id: schema.pipelineStage.id })
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, session.organizationId));
  const known = new Set(stages.map((stage) => stage.id));
  const requested = body.data.ids;
  if (requested.length !== known.size || requested.some((id) => !known.has(id))) {
    return apiError(422, "invalid_order", "El orden debe incluir todas las etapas de la organización");
  }

  await db.transaction(async (tx) => {
    await Promise.all(
      requested.map((id, position) =>
        tx
          .update(schema.pipelineStage)
          .set({ position })
          .where(
            scoped(
              schema.pipelineStage.organizationId,
              session.organizationId,
              eq(schema.pipelineStage.id, id)
            )
          )
      )
    );
  });

  const ordered = await db
    .select()
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        session.organizationId,
        inArray(schema.pipelineStage.id, requested)
      )
    )
    .orderBy(schema.pipelineStage.position);
  return Response.json({ stages: ordered });
});

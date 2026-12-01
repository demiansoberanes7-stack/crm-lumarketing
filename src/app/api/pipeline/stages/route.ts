import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { isPipeline } from "@/lib/pipeline";
import { listPipelineStages } from "@/server/leads/pipeline";

export const dynamic = "force-dynamic";

function pipelineOf(req: Request) {
  const requested = new URL(req.url).searchParams.get("pipeline");
  return isPipeline(requested) ? requested : "prospectos";
}

export const GET = withAuth(async (session, req: Request) => {
  const stages = await listPipelineStages(session.organizationId, pipelineOf(req));
  return Response.json({ stages });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["open", "qualified", "won", "lost"]).optional(),
  pipeline: z.enum(["prospectos", "clientes"]).optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const pipeline = body.data.pipeline ?? pipelineOf(req);

  const db = getDb();
  await listPipelineStages(session.organizationId, pipeline);
  const maxPos = await db
    .select({
      max: sql<number>`coalesce(max(${schema.pipelineStage.position}), -1)`,
    })
    .from(schema.pipelineStage)
    .where(
      and(
        scoped(schema.pipelineStage.organizationId, session.organizationId),
        eq(schema.pipelineStage.pipeline, pipeline)
      )
    );

  const stageId = newId("stage");
  await db
    .insert(schema.pipelineStage)
    .values({
      id: stageId,
      organizationId: session.organizationId,
      name: body.data.name,
      position: (maxPos[0]?.max ?? -1) + 1,
      kind: body.data.kind ?? "open",
      pipeline,
    });
  const [stage] = await db
    .select()
    .from(schema.pipelineStage)
    .where(eq(schema.pipelineStage.id, stageId))
    .limit(1);
  return Response.json({ stage }, { status: 201 });
});

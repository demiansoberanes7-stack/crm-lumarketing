import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { listPipelineStages } from "@/modules/leads/public";
import { authorizeManagerRole } from "@/lib/auth/resource-access";
import { getVisiblePipeline } from "@/modules/leads/public";

export const dynamic = "force-dynamic";

type Viewer = { organizationId: string; userId: string; role: string };

/** La clave siempre sale de la BD: una clave cruda del cliente nunca se consulta directamente. */
async function visibleKey(session: Viewer, requested: string | null): Promise<string | null> {
  const pipeline = await getVisiblePipeline(
    session.organizationId,
    session.userId,
    session.role,
    requested ?? "prospectos"
  );
  return pipeline?.key ?? null;
}

export const GET = withAuth(async (session, req: Request) => {
  const key = await visibleKey(session, new URL(req.url).searchParams.get("pipeline"));
  if (!key) return apiError(404, "pipeline_not_found", "Pipeline no encontrado");
  const stages = await listPipelineStages(session.organizationId, key);
  return Response.json({ stages });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["open", "qualified", "won", "lost"]).optional(),
  pipeline: z.string().min(1).optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  const stageAccess = authorizeManagerRole(session.role, "Solo administración puede configurar etapas.");
  if (!stageAccess.allowed) {
    return apiError(403, "forbidden", stageAccess.message);
  }
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const requested =
    body.data.pipeline ?? new URL(req.url).searchParams.get("pipeline");
  const key = await visibleKey(session, requested);
  if (!key) return apiError(404, "pipeline_not_found", "Pipeline no encontrado");

  const db = getDb();
  await listPipelineStages(session.organizationId, key);
  const maxPos = await db
    .select({
      max: sql<number>`coalesce(max(${schema.pipelineStage.position}), -1)`,
    })
    .from(schema.pipelineStage)
    .where(
      and(
        scoped(schema.pipelineStage.organizationId, session.organizationId),
        eq(schema.pipelineStage.pipeline, key)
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
      pipeline: key,
    });
  const [stage] = await db
    .select()
    .from(schema.pipelineStage)
    .where(eq(schema.pipelineStage.id, stageId))
    .limit(1);
  return Response.json({ stage }, { status: 201 });
});

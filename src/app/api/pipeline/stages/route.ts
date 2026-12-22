import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { isAdminRole } from "@/server/pipeline-inmobiliario/access";

export const dynamic = "force-dynamic";

export const GET = withPermission("prospectos", "view",async (session) => {
  const db = getDb();
  const stages = await db
    .select()
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, session.organizationId))
    .orderBy(asc(schema.pipelineStage.position));
  return Response.json({ stages });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  pipelineKey: z.enum(["general", "inmobiliario"]).optional(),
  // `won`/`lost` son anclas y solo se siembran; el dueño marca etapas de avance.
  kind: z.enum(["open", "qualified"]).optional(),
});

export const POST = withPermission("prospectos", "edit",async (session, req: Request) => {
  if (!isAdminRole(session.role)) {
    return apiError(403, "forbidden", "Sólo un administrador puede crear etapas");
  }
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const pipelineKey = body.data.pipelineKey ?? "general";
  const maxPos = await db
    .select({
      max: sql<number>`coalesce(max(${schema.pipelineStage.position}), -1)`,
    })
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        session.organizationId,
        eq(schema.pipelineStage.pipelineKey, pipelineKey)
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
      pipelineKey,
      // stage_key participa en UNIQUE(organization_id, pipeline_key, stage_key).
      // No puede quedar en el default "": chocaría con cualquier otra etapa custom.
      stageKey: `custom_${newId("stage")}`,
    });
  const [stage] = await db
    .select()
    .from(schema.pipelineStage)
    .where(eq(schema.pipelineStage.id, stageId))
    .limit(1);
  return Response.json({ stage }, { status: 201 });
});

import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { isPipeline, type PipelineKey } from "@/lib/pipeline";
import type { StageKind } from "@/lib/types";
import { ensureSystemPipelines } from "../pipelines";
import { ensurePipelineSchema } from "./pipeline-schema";

type StageTemplate = { name: string; kind: StageKind };

const PROSPECT_STAGES: StageTemplate[] = [
  { name: "Nuevo contacto", kind: "open" },
  { name: "Calificado", kind: "qualified" },
  { name: "Visita agendada", kind: "open" },
  { name: "Negociación", kind: "open" },
  { name: "Cierre ganado", kind: "won" },
  { name: "Cierre perdido", kind: "lost" },
];

const CLIENT_STAGES: StageTemplate[] = [
  { name: "Nuevo cliente", kind: "open" },
  { name: "En seguimiento", kind: "open" },
  { name: "Buscando propiedad", kind: "qualified" },
  { name: "Visita agendada", kind: "open" },
  { name: "Negociación", kind: "open" },
  { name: "Cliente cerrado", kind: "won" },
  { name: "Cierre perdido", kind: "lost" },
];

function templatesFor(pipeline: PipelineKey): StageTemplate[] {
  return pipeline === "clientes" ? CLIENT_STAGES : PROSPECT_STAGES;
}

/** Si la organización aún no tiene etapas de ese pipeline del sistema, las siembra una vez. */
export async function ensurePipelineStages(
  organizationId: string,
  pipeline: PipelineKey
): Promise<void> {
  await ensurePipelineSchema();
  if (!isPipeline(pipeline)) return;
  await ensureSystemPipelines(organizationId);
  const db = getDb();
  const existing = await db
    .select({ id: schema.pipelineStage.id })
    .from(schema.pipelineStage)
    .where(
      and(
        scoped(schema.pipelineStage.organizationId, organizationId),
        eq(schema.pipelineStage.pipeline, pipeline)
      )
    )
    .limit(1);
  if (existing.length > 0) return;

  await db.insert(schema.pipelineStage).values(
    templatesFor(pipeline).map((stage, position) => ({
      id: newId("stage"),
      organizationId,
      name: stage.name,
      position,
      kind: stage.kind,
      pipeline,
    }))
  );
}

export async function listPipelineStages(
  organizationId: string,
  pipeline: PipelineKey
) {
  await ensurePipelineStages(organizationId, pipeline);
  const db = getDb();
  return db
    .select()
    .from(schema.pipelineStage)
    .where(
      and(
        scoped(schema.pipelineStage.organizationId, organizationId),
        eq(schema.pipelineStage.pipeline, pipeline)
      )
    )
    .orderBy(asc(schema.pipelineStage.position), asc(schema.pipelineStage.id));
}

/** Primera etapa abierta o calificada: nunca una de cierre (ganada/perdida). */
export async function firstPipelineStage(
  organizationId: string,
  pipeline: PipelineKey
) {
  const stages = await listPipelineStages(organizationId, pipeline);
  return (
    stages.find((stage) => stage.kind === "open" || stage.kind === "qualified") ?? null
  );
}

/** Pipeline real de una oportunidad, según la etapa donde está. */
export async function leadPipeline(
  organizationId: string,
  leadId: string
): Promise<PipelineKey | null> {
  await ensurePipelineSchema();
  const db = getDb();
  const [row] = await db
    .select({ pipeline: schema.pipelineStage.pipeline })
    .from(schema.lead)
    .innerJoin(schema.pipelineStage, eq(schema.lead.stageId, schema.pipelineStage.id))
    .where(
      and(
        scoped(schema.lead.organizationId, organizationId),
        eq(schema.lead.id, leadId)
      )
    )
    .limit(1);
  return row?.pipeline ?? null;
}

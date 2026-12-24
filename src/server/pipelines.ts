import { and, eq, isNull, or } from "drizzle-orm";
import { canManageTeam } from "@/lib/auth/team-roles";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { StageKind } from "@/lib/types";
import { ensurePipelineSchema } from "./leads/pipeline-schema";

export type PipelineDefinition = {
  id: string;
  key: string;
  name: string;
  ownerUserId: string | null;
  isSystem: boolean;
};

type StageInput = { name: string; kind: StageKind };

const SYSTEM_ROWS = [
  { key: "prospectos", name: "Prospectos" },
  { key: "clientes", name: "Clientes" },
  { key: "renta", name: "Renta" },
] as const;

const SYSTEM_ORDER: Record<string, number> = { prospectos: 0, clientes: 1, renta: 2 };

const DEFAULT_STAGES: readonly StageInput[] = [
  { name: "Nuevo contacto", kind: "open" },
  { name: "Contactado", kind: "open" },
  { name: "Interesado", kind: "qualified" },
  { name: "Negociación", kind: "qualified" },
  { name: "Cierre ganado", kind: "won" },
  { name: "Cierre perdido", kind: "lost" },
];

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortDefinitions(rows: PipelineDefinition[]): PipelineDefinition[] {
  return [...rows].sort((a, b) => {
    if (a.isSystem !== b.isSystem) return a.isSystem ? -1 : 1;
    if (a.isSystem) {
      const order = (SYSTEM_ORDER[a.key] ?? 99) - (SYSTEM_ORDER[b.key] ?? 99);
      if (order !== 0) return order;
    }
    return compareText(a.name, b.name) || compareText(a.key, b.key);
  });
}

/**
 * Organizaciones cuyos pipelines del sistema ya se confirmaron en este proceso.
 * Ninguna ruta los borra ni los archiva, así que basta un INSERT por arranque
 * en vez de uno por cada lectura del tablero.
 */
const organizationsWithSystemPipelines = new Set<string>();

/** Los pipelines del sistema existen en cada organización, siempre. */
export async function ensureSystemPipelines(organizationId: string): Promise<void> {
  await ensurePipelineSchema();
  if (organizationsWithSystemPipelines.has(organizationId)) return;
  const db = getDb();
  await db
    .insert(schema.pipeline)
    .values(
      SYSTEM_ROWS.map((row) => ({
        id: newId("pipeline"),
        organizationId,
        key: row.key,
        name: row.name,
        isSystem: true,
      }))
    )
    .onConflictDoNothing({
      target: [schema.pipeline.organizationId, schema.pipeline.key],
    });
  organizationsWithSystemPipelines.add(organizationId);
}

/** Admin ve todos; advisor ve los del sistema y solo los que él creó. */
export async function listVisiblePipelines(
  organizationId: string,
  userId: string,
  role: string
): Promise<PipelineDefinition[]> {
  await ensureSystemPipelines(organizationId);
  const db = getDb();
  const visibility = canManageTeam(role)
    ? undefined
    : or(eq(schema.pipeline.isSystem, true), eq(schema.pipeline.ownerUserId, userId));
  const rows = await db
    .select({
      id: schema.pipeline.id,
      key: schema.pipeline.key,
      name: schema.pipeline.name,
      ownerUserId: schema.pipeline.ownerUserId,
      isSystem: schema.pipeline.isSystem,
    })
    .from(schema.pipeline)
    .where(
      scoped(
        schema.pipeline.organizationId,
        organizationId,
        isNull(schema.pipeline.archivedAt),
        visibility
      )
    );
  return sortDefinitions(rows);
}

export async function getVisiblePipeline(
  organizationId: string,
  userId: string,
  role: string,
  key: string
): Promise<PipelineDefinition | null> {
  const pipelines = await listVisiblePipelines(organizationId, userId, role);
  return pipelines.find((pipeline) => pipeline.key === key) ?? null;
}

/** Cualquier advisor crea su pipeline; las etapas nacen con la definición. */
export async function createUserPipeline(input: {
  organizationId: string;
  userId: string;
  name: string;
  stages?: StageInput[];
}): Promise<PipelineDefinition> {
  const name = input.name.trim();
  if (name.length < 1 || name.length > 120) {
    throw new Error("El nombre del pipeline debe tener entre 1 y 120 caracteres.");
  }
  const stages = input.stages && input.stages.length > 0 ? input.stages : DEFAULT_STAGES;
  if (stages.length < 1) {
    throw new Error("El pipeline debe tener al menos una etapa.");
  }

  await ensurePipelineSchema();
  const id = newId("pipeline");
  const key = id.slice(4, 20);
  const db = getDb();

  return db.transaction(async (tx) => {
    await tx.insert(schema.pipeline).values({
      id,
      organizationId: input.organizationId,
      key,
      name,
      ownerUserId: input.userId,
      isSystem: false,
      createdBy: input.userId,
    });
    await tx.insert(schema.pipelineStage).values(
      stages.map((stage, position) => ({
        id: newId("stage"),
        organizationId: input.organizationId,
        name: stage.name,
        position,
        kind: stage.kind,
        pipeline: key,
      }))
    );
    return {
      id,
      key,
      name,
      ownerUserId: input.userId,
      isSystem: false,
    };
  });
}

/** Archiva un pipeline personal sin tocar sus etapas, leads ni historial. */
export async function archiveUserPipeline(input: {
  organizationId: string;
  key: string;
}): Promise<PipelineDefinition | null> {
  await ensurePipelineSchema();
  const db = getDb();
  const [existing] = await db
    .select({
      id: schema.pipeline.id,
      key: schema.pipeline.key,
      name: schema.pipeline.name,
      ownerUserId: schema.pipeline.ownerUserId,
      isSystem: schema.pipeline.isSystem,
    })
    .from(schema.pipeline)
    .where(
      scoped(
        schema.pipeline.organizationId,
        input.organizationId,
        eq(schema.pipeline.key, input.key),
        isNull(schema.pipeline.archivedAt)
      )
    )
    .limit(1);

  if (!existing || existing.isSystem) return null;

  await db
    .update(schema.pipeline)
    .set({ archivedAt: new Date() })
    .where(
      and(
        eq(schema.pipeline.id, existing.id),
        eq(schema.pipeline.organizationId, input.organizationId),
        isNull(schema.pipeline.archivedAt)
      )
    );

  return existing;
}

import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { isAdminRole } from "@/server/pipeline-inmobiliario/access";

export const dynamic = "force-dynamic";

const reorderSchema = z.object({
  pipelineKey: z.enum(["general", "inmobiliario"]),
  stageIds: z.array(z.string().min(1)).min(1).max(100),
});

/** Reordena el pipeline completo en una transacción, nunca con PATCH parciales. */
export const POST = withPermission("prospectos", "edit",async (session, req: Request) => {
  if (!isAdminRole(session.role)) {
    return apiError(403, "forbidden", "Sólo un administrador puede reordenar etapas");
  }
  const body = await parseBody(req, reorderSchema);
  if (!body.ok) return body.response;

  const { pipelineKey, stageIds } = body.data;
  if (new Set(stageIds).size !== stageIds.length) {
    return apiError(422, "duplicate_stage", "La lista de etapas contiene duplicados");
  }

  try {
    const stages = await getDb().transaction(async (tx) => {
      const current = await tx
        .select()
        .from(schema.pipelineStage)
        .where(
          scoped(
            schema.pipelineStage.organizationId,
            session.organizationId,
            eq(schema.pipelineStage.pipelineKey, pipelineKey)
          )
        )
        .orderBy(asc(schema.pipelineStage.id))
        .for("update");

      const byId = new Map(current.map((stage) => [stage.id, stage]));
      if (
        current.length !== stageIds.length ||
        stageIds.some((id) => !byId.has(id))
      ) {
        throw new ReorderError(
          422,
          "incomplete_stage_order",
          "El orden debe incluir todas las etapas de este pipeline"
        );
      }

      const updated = [];
      for (const [position, id] of stageIds.entries()) {
        const [stage] = await tx
          .update(schema.pipelineStage)
          .set({ position })
          .where(
            scoped(
              schema.pipelineStage.organizationId,
              session.organizationId,
              eq(schema.pipelineStage.id, id),
              eq(schema.pipelineStage.pipelineKey, pipelineKey)
            )
          )
          .returning();
        if (!stage) {
          throw new ReorderError(409, "stage_conflict", "La etapa cambió durante el reordenamiento");
        }
        updated.push(stage);
      }
      return updated;
    });
    return Response.json({ stages });
  } catch (error) {
    if (error instanceof ReorderError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
});

class ReorderError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

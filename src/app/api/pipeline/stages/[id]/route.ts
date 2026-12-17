import { asc, count, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { ensurePipelineSchema } from "@/modules/leads/public";
import { authorizeManagerRole } from "@/lib/auth/resource-access";
import { relocateLeadsFromStage } from "@/modules/leads/public";
import { getVisiblePipeline } from "@/modules/leads/public";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };
type Viewer = { organizationId: string; userId: string; role: string };

const patchSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  position: z.number().int().min(0).optional(),
  kind: z.enum(["open", "qualified", "won", "lost"]).optional(),
});

/**
 * Resuelve la etapa dentro del tenant y comprueba que su pipeline es visible
 * para la sesión. Sin esta puerta una etapa ajena podría renombrarse, moverse
 * o borrarse con solo conocer su id.
 */
async function loadContext(session: Viewer, id: string) {
  await ensurePipelineSchema();
  const db = getDb();
  const [stage] = await db
    .select()
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        session.organizationId,
        eq(schema.pipelineStage.id, id)
      )
    )
    .limit(1);
  if (!stage) return null;

  const pipeline = await getVisiblePipeline(
    session.organizationId,
    session.userId,
    session.role,
    stage.pipeline
  );
  if (!pipeline) return null;

  const siblings = await db
    .select({ id: schema.pipelineStage.id })
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        session.organizationId,
        eq(schema.pipelineStage.pipeline, pipeline.key)
      )
    )
    .orderBy(asc(schema.pipelineStage.position), asc(schema.pipelineStage.id));
  return { stage, key: pipeline.key, siblings };
}

export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  const stageAccess = authorizeManagerRole(session.role, "Solo administración puede configurar etapas.");
  if (!stageAccess.allowed) {
    return apiError(403, "forbidden", stageAccess.message);
  }
  const { id } = await ctx.params;
  const context = await loadContext(session, id);
  if (!context) return apiError(404, "not_found", "Etapa no encontrada");

  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const { name, kind, position } = body.data;

  if (position === undefined) {
    await db
      .update(schema.pipelineStage)
      .set({
        ...(name !== undefined ? { name } : {}),
        ...(kind !== undefined ? { kind } : {}),
      })
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          session.organizationId,
          eq(schema.pipelineStage.id, id)
        )
      );
  } else {
    // Reordenar el pipeline completo en una sola transacción: las posiciones
    // quedan 0..n-1 sin huecos ni duplicados, aunque dos clientes escriban a la vez.
    const ids = context.siblings.map((sibling) => sibling.id).filter((siblingId) => siblingId !== id);
    const target = Math.min(Math.max(position, 0), ids.length);
    ids.splice(target, 0, id);
    await db.transaction(async (tx) => {
      for (const [pos, stageId] of ids.entries()) {
        await tx
          .update(schema.pipelineStage)
          .set({
            position: pos,
            ...(stageId === id && name !== undefined ? { name } : {}),
            ...(stageId === id && kind !== undefined ? { kind } : {}),
          })
          .where(
            scoped(
              schema.pipelineStage.organizationId,
              session.organizationId,
              eq(schema.pipelineStage.id, stageId)
            )
          );
      }
    });
  }

  const [stage] = await db
    .select()
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        session.organizationId,
        eq(schema.pipelineStage.id, id)
      )
    )
    .limit(1);
  if (!stage) return apiError(404, "not_found", "Etapa no encontrada");
  return Response.json({ stage });
});

export const DELETE = withAuth(async (session, req: Request, ctx: Params) => {
  const stageAccess = authorizeManagerRole(session.role, "Solo administración puede configurar etapas.");
  if (!stageAccess.allowed) {
    return apiError(403, "forbidden", stageAccess.message);
  }
  const { id } = await ctx.params;
  const context = await loadContext(session, id);
  if (!context) return apiError(404, "not_found", "Etapa no encontrada");

  const { stage } = context;
  // Borrar la última etapa dejaría el pipeline vacío y `ensurePipelineStages`
  // lo resembraría en la próxima lectura, resucitando etapas que nadie pidió.
  if (context.siblings.length <= 1) {
    return apiError(409, "last_stage", "No se puede eliminar la última etapa del pipeline.");
  }

  const url = new URL(req.url);
  const moveTo = url.searchParams.get("moveTo");
  const db = getDb();
  const leadsInStage = await db
    .select({ n: count() })
    .from(schema.lead)
    .where(
      scoped(
        schema.lead.organizationId,
        session.organizationId,
        eq(schema.lead.stageId, id)
      )
    );
  const n = leadsInStage[0]?.n ?? 0;

  if (n > 0) {
    if (!moveTo) {
      return apiError(
        409,
        "stage_has_leads",
        "La etapa tiene tarjetas: indica ?moveTo=<etapa destino> para reasignarlas"
      );
    }
    const dest = await db
      .select({ id: schema.pipelineStage.id, pipeline: schema.pipelineStage.pipeline })
      .from(schema.pipelineStage)
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          session.organizationId,
          eq(schema.pipelineStage.id, moveTo)
        )
      )
      .limit(1);
    if (!dest[0] || moveTo === id || dest[0].pipeline !== stage.pipeline) {
      return apiError(422, "invalid_move_to", "Etapa destino inválida");
    }
    // Por la puerta única, un evento por lead: el embudo debe poder explicar
    // por qué treinta tarjetas cambiaron de columna el mismo minuto.
    await relocateLeadsFromStage({
      organizationId: session.organizationId,
      fromStageId: id,
      toStageId: moveTo,
      actorUserId: session.userId,
    });
  }

  const remaining = context.siblings
    .map((sibling) => sibling.id)
    .filter((siblingId) => siblingId !== id);
  await db.transaction(async (tx) => {
    await tx
      .delete(schema.pipelineStage)
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          session.organizationId,
          eq(schema.pipelineStage.id, id)
        )
      );
    // Cerrar el hueco en la misma transacción deja posiciones contiguas y únicas.
    for (const [position, stageId] of remaining.entries()) {
      await tx
        .update(schema.pipelineStage)
        .set({ position })
        .where(
          scoped(
            schema.pipelineStage.organizationId,
            session.organizationId,
            eq(schema.pipelineStage.id, stageId)
          )
        );
    }
  });
  return Response.json({ deleted: true, movedLeads: n });
});

import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { isCanonicalInmobiliarioStage } from "@/lib/pipeline-inmobiliario/stages";
import { isAdminRole } from "@/server/pipeline-inmobiliario/access";
import { PipelineInmobiliarioError } from "@/server/pipeline-inmobiliario/service";
import {
  dispatchLeadMovedEffects,
  LeadRelocationError,
  relocateLeadsFromStage,
  type MoveSuccess,
} from "@/server/leads/stage-history";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  position: z.number().int().min(0).optional(),
  // El dueño marca/quita "calificado"; `won`/`lost` son anclas inmutables.
  kind: z.enum(["open", "qualified"]).optional(),
});

export const PATCH = withPermission("prospectos", "edit", async (session, req: Request, ctx: Params) => {
  if (!isAdminRole(session.role)) {
    return apiError(403, "forbidden", "Sólo un administrador puede editar etapas");
  }
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  try {
    const stage = await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(schema.pipelineStage)
        .where(
          scoped(
            schema.pipelineStage.organizationId,
            session.organizationId,
            eq(schema.pipelineStage.id, id)
          )
        )
        .limit(1)
        .for("update");
      if (!current) return null;

      const canonical = isCanonicalInmobiliarioStage(
        current.pipelineKey,
        current.stageKey
      );
      if (
        body.data.kind !== undefined &&
        body.data.kind !== current.kind &&
        (canonical || current.kind === "won" || current.kind === "lost")
      ) {
        throw new PipelineInmobiliarioError(
          409,
          "canonical_stage_kind",
          "El tipo de una etapa canónica no se puede cambiar"
        );
      }

      const [updated] = await tx
        .update(schema.pipelineStage)
        .set({
          ...(body.data.name !== undefined ? { name: body.data.name } : {}),
          ...(body.data.position !== undefined
            ? { position: body.data.position }
            : {}),
          ...(body.data.kind !== undefined ? { kind: body.data.kind } : {}),
        })
        .where(
          scoped(
            schema.pipelineStage.organizationId,
            session.organizationId,
            eq(schema.pipelineStage.id, id)
          )
        )
        .returning();
      return updated ?? null;
    });
    if (!stage) return apiError(404, "not_found", "Etapa no encontrada");
    return Response.json({ stage });
  } catch (error) {
    if (error instanceof PipelineInmobiliarioError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
});

export const DELETE = withPermission("prospectos", "edit", async (session, req: Request, ctx: Params) => {
  if (!isAdminRole(session.role)) {
    return apiError(403, "forbidden", "Sólo un administrador puede eliminar etapas");
  }
  const { id } = await ctx.params;
  const moveTo = new URL(req.url).searchParams.get("moveTo");
  const db = getDb();

  let outcome:
    | { kind: "not_found" }
    | { kind: "ok"; movedLeads: number; movements: MoveSuccess[] };
  try {
    outcome = await db.transaction(async (tx) => {
      const [stage] = await tx
        .select()
        .from(schema.pipelineStage)
        .where(
          scoped(
            schema.pipelineStage.organizationId,
            session.organizationId,
            eq(schema.pipelineStage.id, id)
          )
        )
        .limit(1)
        .for("update");
      if (!stage) return { kind: "not_found" as const };

      const canonical = isCanonicalInmobiliarioStage(
        stage.pipelineKey,
        stage.stageKey
      );
      if (canonical || stage.kind === "won" || stage.kind === "lost") {
        throw new PipelineInmobiliarioError(
          409,
          canonical ? "canonical_stage" : "anchor_stage",
          canonical
            ? "Las etapas canónicas del pipeline no se pueden eliminar"
            : 'Las etapas ancla ("ganado" y "perdido") no se pueden eliminar'
        );
      }

      const [leadCount] = await tx
        .select({ n: count() })
        .from(schema.lead)
        .where(
          scoped(
            schema.lead.organizationId,
            session.organizationId,
            eq(schema.lead.stageId, id)
          )
        );
      const movedLeads = leadCount?.n ?? 0;
      let movements: MoveSuccess[] = [];

      if (movedLeads > 0) {
        if (!moveTo) {
          throw new PipelineInmobiliarioError(
            409,
            "stage_has_leads",
            "La etapa tiene tarjetas: indica ?moveTo=<etapa destino> para reasignarlas"
          );
        }
        const [destination] = await tx
          .select()
          .from(schema.pipelineStage)
          .where(
            scoped(
              schema.pipelineStage.organizationId,
              session.organizationId,
              eq(schema.pipelineStage.id, moveTo)
            )
          )
          .limit(1);
        if (
          !destination ||
          destination.id === stage.id ||
          destination.pipelineKey !== stage.pipelineKey
        ) {
          throw new PipelineInmobiliarioError(
            422,
            "invalid_move_to",
            "Etapa destino inválida o de otro pipeline"
          );
        }
        const relocation = await relocateLeadsFromStage({
          organizationId: session.organizationId,
          fromStageId: id,
          toStageId: moveTo,
          actorUserId: session.userId,
          executor: tx,
        });
        movements = relocation.movements;
      }

      await tx
        .delete(schema.pipelineStage)
        .where(
          scoped(
            schema.pipelineStage.organizationId,
            session.organizationId,
            eq(schema.pipelineStage.id, id)
          )
        );
      return { kind: "ok" as const, movedLeads, movements };
    });
  } catch (error) {
    if (error instanceof PipelineInmobiliarioError) {
      return apiError(error.status, error.code, error.message);
    }
    if (error instanceof LeadRelocationError) {
      return apiError(
        error.code === "stage_conflict" ? 409 : 422,
        error.code,
        error.message
      );
    }
    throw error;
  }

  if (outcome.kind === "not_found") {
    return apiError(404, "not_found", "Etapa no encontrada");
  }
  for (const movement of outcome.movements) {
    await dispatchLeadMovedEffects(
      {
        organizationId: session.organizationId,
        leadId: movement.lead.id,
        toStageId: movement.toStageId,
        actorUserId: session.userId,
        source: "sistema",
      },
      movement
    );
  }
  return Response.json({ deleted: true, movedLeads: outcome.movedLeads });
});

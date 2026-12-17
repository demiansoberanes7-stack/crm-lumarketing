import { authorizeResource } from "@/lib/auth/resource-access";
import { validateStageTransition } from "../domain/stage-transitions";
import type {
  LeadMoveResult,
  LeadQueryGateway,
  LeadStageGateway,
  LeadTransitionRequest,
} from "../domain/ports";
import {
  drizzleLeadQueryGateway,
  drizzleStageGateway,
} from "../infrastructure/drizzle-gateways";

export type StageTransitionDeps = {
  stages?: LeadStageGateway;
  queries?: LeadQueryGateway;
};

export async function transitionLeadStage(
  request: LeadTransitionRequest & { toKind?: "open" | "qualified" | "won" | "lost" },
  deps: StageTransitionDeps = {}
): Promise<LeadMoveResult> {
  const access = authorizeResource(request.ctx, {
    permission: "quotes:write",
    resource: { organizationId: request.ctx.organizationId },
    deniedMessage: "No tienes permiso para mover oportunidades",
  });
  if (!access.allowed) return { ok: false, reason: "forbidden" };

  if (request.toKind) {
    const check = validateStageTransition({
      changed: true,
      toKind: request.toKind,
      lossReason: request.lossReason,
    });
    if (!check.ok) return { ok: false, reason: check.reason };
  }

  const stages = deps.stages ?? drizzleStageGateway;
  return stages.move({
    organizationId: request.ctx.organizationId,
    leadId: request.leadId,
    toStageId: request.toStageId,
    source: request.source,
    position: request.position,
    actorUserId: request.ctx.userId,
    lossReason: request.lossReason,
    lossNote: request.lossNote,
  });
}

export async function listCommercialStages(
  organizationId: string,
  pipeline: "prospectos" | "clientes",
  deps: StageTransitionDeps = {}
) {
  const queries = deps.queries ?? drizzleLeadQueryGateway;
  return queries.listStages(organizationId, pipeline);
}

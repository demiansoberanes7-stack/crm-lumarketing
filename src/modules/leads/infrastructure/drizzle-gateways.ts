import type { PipelineKey } from "@/lib/pipeline";
import {
  firstPipelineStage,
  listPipelineStages,
} from "@/server/leads/pipeline";
import { moveLeadToStage } from "@/server/leads/stage-history";
import type {
  LeadMoveInput,
  LeadMoveResult,
  LeadQueryGateway,
  LeadStageGateway,
  LeadStageView,
} from "../domain/ports";

export const drizzleStageGateway: LeadStageGateway = {
  move(input: LeadMoveInput): Promise<LeadMoveResult> {
    return moveLeadToStage(input) as Promise<LeadMoveResult>;
  },
};

export const drizzleLeadQueryGateway: LeadQueryGateway = {
  async listStages(
    organizationId: string,
    pipeline: PipelineKey
  ): Promise<LeadStageView[]> {
    const rows = await listPipelineStages(organizationId, pipeline);
    return rows as LeadStageView[];
  },
  async firstStage(
    organizationId: string,
    pipeline: PipelineKey
  ): Promise<LeadStageView | null> {
    const row = await firstPipelineStage(organizationId, pipeline);
    return (row as LeadStageView | undefined) ?? null;
  },
};

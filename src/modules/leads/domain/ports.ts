import type { BusinessContext } from "@/lib/tenant/context";
import type { PipelineKey } from "@/lib/pipeline";
import type { LossReason, StageChangeSource, StageKind } from "@/lib/types";

export type LeadMoveInput = {
  organizationId: string;
  leadId: string;
  toStageId: string;
  position?: number;
  actorUserId?: string | null;
  source: StageChangeSource;
  lossReason?: LossReason | null;
  lossNote?: string | null;
  occurredAt?: Date;
  allowArchived?: boolean;
  extra?: Record<string, unknown>;
};

export type LeadMoveResult =
  | { ok: true; lead: unknown; changed: boolean }
  | {
      ok: false;
      reason:
        | "lead_not_found"
        | "stage_not_found"
        | "loss_reason_required"
        | "custom_pipeline_conflict"
      | "forbidden";
    };

export type LeadStageGateway = {
  move(input: LeadMoveInput): Promise<LeadMoveResult>;
};

export type LeadStageView = {
  id: string;
  name: string;
  position: number;
  kind: StageKind;
  pipeline: PipelineKey;
};

export type LeadQueryGateway = {
  listStages(organizationId: string, pipeline: PipelineKey): Promise<LeadStageView[]>;
  firstStage(organizationId: string, pipeline: PipelineKey): Promise<LeadStageView | null>;
};

export type LeadTransitionRequest = {
  leadId: string;
  toStageId: string;
  source: StageChangeSource;
  position?: number;
  lossReason?: LossReason | null;
  lossNote?: string | null;
  ctx: BusinessContext;
};

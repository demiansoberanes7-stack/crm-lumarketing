export { leadsModule } from "./manifest";
export {
  stageTemplatesFor,
  firstOpeningTemplate,
  type PipelineStageTemplate,
} from "./domain/pipeline-definitions";
export {
  isOpeningStage,
  isTerminalStage,
  requiresLossReason,
  validateStageTransition,
  type StageTransitionCheck,
  type StageTransitionDecision,
} from "./domain/stage-transitions";
export {
  PRIORITY_VALUES,
  PRIORITY_LABELS,
  isPriority,
  priorityRank,
  byPriority,
} from "./domain/priority";
export {
  transitionLeadStage,
  listCommercialStages,
  type StageTransitionDeps,
} from "./application/lead-transitions";
export type {
  LeadMoveInput,
  LeadMoveResult,
  LeadQueryGateway,
  LeadStageGateway,
  LeadStageView,
  LeadTransitionRequest,
} from "./domain/ports";
export {
  archiveLeadFromPipeline,
  archiveUserPipeline,
  createLeadForContact,
  createUserPipeline,
  ensureContactInPipeline,
  ensurePipelineSchema,
  ensurePipelineStages,
  ensureSystemPipelines,
  firstPipelineStage,
  getVisiblePipeline,
  lastLossReason,
  leadPipeline,
  listPipelineStages,
  listVisiblePipelines,
  moveLeadToStage,
  onLeadActivity,
  recordLeadCreated,
  relocateLeadsFromStage,
  updateLead,
  type MoveInput,
  type MoveResult,
  type PipelineDefinition,
  type UpdateLeadInput,
  type UpdateLeadResult,
} from "./adapters";

import { recordAuditEvent, type AuditResult } from "./service";
import type { RecordAuditInput } from "./service";

export type UnifiedAuditActor = {
  type: "user" | "agent" | "system";
  id?: string | null;
  label?: string | null;
};

export type UnifiedAuditInput = {
  organizationId: string;
  actor?: UnifiedAuditActor;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  result?: AuditResult;
  correlationId?: string | null;
  metadata?: Record<string, unknown> | null;
};

export function toAuditRecordInput(input: UnifiedAuditInput): RecordAuditInput {
  const actor = input.actor ?? { type: "system" as const };
  return {
    organizationId: input.organizationId,
    actor: {
      type: actor.type,
      userId: actor.id ?? null,
      label: actor.label ?? null,
    },
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId ?? null,
    result: input.result ?? "success",
    correlationId: input.correlationId ?? null,
    metadata: input.metadata ?? null,
  };
}

export async function recordUnifiedAudit(input: UnifiedAuditInput): Promise<void> {
  await recordAuditEvent(toAuditRecordInput(input));
}

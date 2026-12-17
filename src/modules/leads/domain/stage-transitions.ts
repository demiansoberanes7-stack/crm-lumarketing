import type { StageKind } from "@/lib/types";

export type StageTransitionCheck = {
  readonly changed: boolean;
  readonly toKind: StageKind | null;
  readonly lossReason?: string | null;
};

export type StageTransitionDecision =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "loss_reason_required" };

export function isOpeningStage(kind: StageKind): boolean {
  return kind === "open" || kind === "qualified";
}

export function isTerminalStage(kind: StageKind): boolean {
  return kind === "won" || kind === "lost";
}

export function requiresLossReason(kind: StageKind): boolean {
  return kind === "lost";
}

export function validateStageTransition(
  input: StageTransitionCheck
): StageTransitionDecision {
  if (
    input.changed &&
    input.toKind !== null &&
    requiresLossReason(input.toKind) &&
    !input.lossReason
  ) {
    return { ok: false, reason: "loss_reason_required" };
  }
  return { ok: true };
}

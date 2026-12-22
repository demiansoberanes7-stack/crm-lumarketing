export const LISTING_STATUSES = [
  "borrador",
  "activa",
  "apartada",
  "vendida",
  "rentada",
  "retirada",
] as const;

export type ListingStatus = (typeof LISTING_STATUSES)[number];
export type ListingOperation = "venta" | "renta";
export type TransitionError =
  | "invalid_transition"
  | "reason_required"
  | "contract_required"
  | "operation_mismatch";

const TRANSITIONS: Record<ListingStatus, readonly ListingStatus[]> = {
  borrador: ["activa", "retirada"],
  activa: ["apartada", "vendida", "rentada", "retirada"],
  apartada: ["activa", "vendida", "rentada", "retirada"],
  vendida: [],
  rentada: ["activa"],
  retirada: ["borrador", "activa"],
};

export function validateListingTransition(input: {
  from: ListingStatus;
  to: ListingStatus;
  operation: ListingOperation;
  reason?: string | null;
  contractActivated?: boolean;
  contractTerminated?: boolean;
}): { ok: true } | { ok: false; code: TransitionError } {
  const reason = input.reason?.trim() ?? "";
  if (!TRANSITIONS[input.from].includes(input.to)) {
    return { ok: false, code: "invalid_transition" };
  }
  if (
    (input.from === "apartada" && input.to === "activa") ||
    (input.from === "retirada" && (input.to === "activa" || input.to === "borrador")) ||
    (input.from === "rentada" && input.to === "activa")
  ) {
    if (!reason) return { ok: false, code: "reason_required" };
  }
  if (input.from === "rentada" && input.to === "activa" && !input.contractTerminated) {
    return { ok: false, code: "contract_required" };
  }
  if (input.to === "vendida" && input.operation !== "venta") {
    return { ok: false, code: "operation_mismatch" };
  }
  if (input.to === "rentada") {
    if (input.operation !== "renta") return { ok: false, code: "operation_mismatch" };
    if (!input.contractActivated) return { ok: false, code: "contract_required" };
  }
  return { ok: true };
}

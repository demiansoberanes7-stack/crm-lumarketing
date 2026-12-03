import { apiError } from "@/lib/api";
import { ModuloInsumosError } from "./service";

export function moduloInsumosErrorResponse(error: unknown): Response {
  if (!(error instanceof ModuloInsumosError)) {
    return apiError(500, "modulo_insumos_internal", "No se pudo completar la operación de Insumos.");
  }
  const status = error.code.endsWith("not_found") ? 404
    : ["instruction_exists", "version_conflict", "production_duplicate", "stock_insufficient"].includes(error.code) ? 409
      : ["instruction_incomplete", "instruction_empty", "invalid_pieces", "stock_unknown", "production_incomplete"].includes(error.code) ? 422
        : 400;
  return apiError(status, error.code, error.message);
}

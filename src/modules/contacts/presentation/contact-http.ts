/**
 * Traducción HTTP de resultados del dominio Contactos. La usan los handlers
 * para conservar exactamente los códigos de estado históricos; ninguna regla
 * de negocio ni SQL vive aquí.
 */
export type ContactWriteCode =
  | "name"
  | "phone"
  | "medium"
  | "member"
  | "referrer"
  | "duplicate"
  | "no_stage"
  | "pipeline"
  | "not_found";

export function contactCreateStatus(code: ContactWriteCode): number {
  return code === "duplicate" ? 409 : 422;
}

export function contactUpdateStatus(code: ContactWriteCode): number {
  return code === "not_found" ? 404 : code === "duplicate" ? 409 : 422;
}

export function leadMoveStatus(code: string): number {
  return code === "not_found" ? 404 : code === "invalid_stage" ? 422 : 409;
}

/**
 * Errores de dominio del shared kernel. No dependen de Next, React ni Drizzle:
 * la capa de presentación decide el status HTTP al traducirlos.
 */

export type DomainErrorCode =
  | "name"
  | "phone"
  | "medium"
  | "member"
  | "duplicate"
  | "no_stage"
  | "pipeline"
  | "not_found"
  | "forbidden"
  | "unauthorized"
  | "cross_organization"
  | "invalid_body"
  | "conflict";

export class DomainError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.name = "DomainError";
    this.code = code;
  }
}

export type DomainResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: DomainError };

/** Forma usada hoy por los servicios de aplicación: `{ ok, code, message }`. */
export type LegacyDomainResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: DomainErrorCode; readonly message: string };

export function domainFailure(code: DomainErrorCode, message: string): DomainError {
  return new DomainError(code, message);
}

export function toLegacyFailure(error: DomainError): {
  ok: false;
  code: DomainErrorCode;
  message: string;
} {
  return { ok: false, code: error.code, message: error.message };
}

export function isDomainFailure(
  value: unknown
): value is { ok: false; code: DomainErrorCode; message: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    value.ok === false &&
    "code" in value &&
    "message" in value
  );
}

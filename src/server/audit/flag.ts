/** Registro de actividad y control de sesiones. Apagado por defecto (ADR-001): `AUDIT_LOG=on`. */
export function auditEnabled(): boolean {
  return ["on", "1", "true", "yes"].includes((process.env.AUDIT_LOG ?? "").trim().toLowerCase());
}

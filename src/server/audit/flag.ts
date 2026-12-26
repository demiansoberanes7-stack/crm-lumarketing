import { featureOn } from "@/server/features";

/** Registro de actividad y control de sesiones. Apagado por defecto (ADR-001): `AUDIT_LOG=on` o `FUNCIONES_NUEVAS`. */
export function auditEnabled(): boolean {
  return featureOn("auditoria") || ["on", "1", "true", "yes"].includes((process.env.AUDIT_LOG ?? "").trim().toLowerCase());
}

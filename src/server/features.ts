/**
 * Funciones nuevas, apagadas por defecto (ADR-001). Una sola variable para no
 * llenar el panel: `FUNCIONES_NUEVAS=todas`, o una lista: `proyectos,salud`.
 */
export const NEW_FEATURES = ["auditoria", "proyectos", "copiloto", "salud", "reportes", "fotos", "push", "saas", "ads", "asistente", "efectos"] as const;
export type NewFeature = (typeof NEW_FEATURES)[number];

export function featureOn(feature: NewFeature): boolean {
  const listed = (process.env.FUNCIONES_NUEVAS ?? "").toLowerCase().split(/[\s,;]+/).filter(Boolean);
  return listed.includes("todas") || listed.includes(feature);
}

/**
 * Centro de notificaciones (specs/025): bandera de despliegue, patrón ADR-001.
 * Apagado: no se registran eventos, no arranca su tarea y sus rutas dan 404.
 */
const ON_VALUES = new Set(["on", "1", "true", "si", "sí", "yes"]);

export function parseNotificationsFlag(raw: string | undefined): boolean {
  return ON_VALUES.has((raw ?? "").trim().toLowerCase());
}

/** De `process.env` directo, no por `getEnv()`: ver `agenda/flag.ts`. */
export function notificationsEnabled(): boolean {
  return parseNotificationsFlag(process.env.NOTIFICATIONS);
}

export function notificationsDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}

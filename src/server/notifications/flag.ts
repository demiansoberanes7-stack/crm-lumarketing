/**
 * Centro de notificaciones (specs/025): bandera de despliegue, patrón ADR-001.
 * Encendido por decisión del dueño (26-dic-2026); `NOTIFICATIONS=off` lo apaga.
 * Apagado: no se registran eventos, no arranca su tarea y sus rutas dan 404.
 */
const OFF_VALUES = new Set(["off", "0", "false", "no"]);

export function parseNotificationsFlag(raw: string | undefined): boolean {
  return !OFF_VALUES.has((raw ?? "").trim().toLowerCase());
}

/** De `process.env` directo, no por `getEnv()`: ver `agenda/flag.ts`. */
export function notificationsEnabled(): boolean {
  return parseNotificationsFlag(process.env.NOTIFICATIONS);
}

export function notificationsDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}

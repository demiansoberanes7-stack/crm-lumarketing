/**
 * Monitoreo y Conexión Web (Multi-Instancia), ADR-003.
 *
 * Cruza negocios a propósito, así que nunca se enciende sola: sin
 * `GLOBAL_CHANNEL=on` el panel no existe y sus rutas responden 404. Se lee de
 * `process.env` directo por la misma razón que `agendaEnabled()`.
 */
const ON_VALUES = new Set(["on", "1", "true", "si", "sí", "yes"]);

export function globalChannelEnabled(): boolean {
  return ON_VALUES.has((process.env.GLOBAL_CHANNEL ?? "").trim().toLowerCase());
}

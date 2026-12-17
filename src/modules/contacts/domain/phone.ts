/**
 * Normalizaciones de teléfono puras, sin dependencias externas.
 *
 * El formulario permite espacios y signos; la identidad WhatsApp siempre va
 * en dígitos. `normalizeMx` es simétrica: se aplica al leer y al escribir
 * `wa_identity` para que `521...` y `52...` resuelvan al mismo contacto.
 */
export function normalizeContactPhone(value: string): string {
  return value.trim().replace(/\D/g, "");
}

/** Normaliza un número al formato canónico (Móviles MX: 521 → 52). */
export function normalizeMx(phone: string): string {
  if (/^521\d{10}$/.test(phone)) {
    return `52${phone.slice(3)}`;
  }
  return phone;
}

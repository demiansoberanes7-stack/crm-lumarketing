/** Primer tramo de las direcciones que ya usa el CRM: un enlace corto no puede llamarse igual. */
export const RESERVED_SLUGS = new Set([
  "agent", "automations", "balance", "bookings", "branches", "broadcasts", "catalog", "commercial", "contacts", "contratos", "copiloto", "cuenta",
  "dashboard", "email", "expedientes", "fotos", "hojas", "ia-automatizacion", "inbox", "inicio", "inteligencia", "lab", "modulo-insumos", "notificaciones",
  "ofertas", "pipeline", "projects", "prospectos", "publicaciones", "quotes", "recordatorios", "segmentos", "settings", "suppliers", "tareas", "volantes",
  "crear-negocio", "login", "recuperar", "register", "suspendido",
  "api", "avance", "c", "embed", "entrega", "inventario", "l", "legal", "mcp", "oauth", "brand", "manuales", "modelos", "plugin", "widget", "advisor-web-template",
  "admin", "calendario", "clientes", "www",
]);
export const SHORT_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX = 70;

/** «Casa en venta | Camino Verde» → `casa-en-venta-camino-verde`. Corta en palabra completa. */
export function slugOf(text: string): string {
  const clean = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (clean.length <= MAX) return clean;
  const cut = clean.slice(0, MAX + 1);
  return cut.slice(0, cut.lastIndexOf("-") > 20 ? cut.lastIndexOf("-") : MAX).replace(/-+$/, "");
}

/** Nombres por probar, del más corto al que ya no choca. */
export function* slugCandidates(names: string[]): Generator<string> {
  const bases = [...new Set(names.map(slugOf).filter((slug) => slug.length > 1))];
  if (bases.length === 0) bases.push("catalogo");
  for (const base of bases) if (!RESERVED_SLUGS.has(base)) yield base;
  const last = bases.at(-1)!;
  for (let number = 2; number < 1000; number += 1) yield `${last}-${number}`;
}

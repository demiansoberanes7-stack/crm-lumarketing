/** Nombres del registro de actividad. Los comparten el servidor y la pantalla. */
export const AUDIT_ACTIONS = {
  crear: "Creó", cambiar: "Cambió", eliminar: "Eliminó", archivar: "Archivó", recuperar: "Recuperó",
  enviar: "Envió", descargar: "Descargó", entrar: "Entró", salir: "Salió", cerrar_sesion: "Cerró la sesión de",
} as const;
export type AuditAction = keyof typeof AUDIT_ACTIONS;

/** Primer tramo de la dirección de la API → módulo que la persona conoce. */
const MODULE_OF: Record<string, string> = {
  contacts: "Contactos", conversations: "Bandeja", quotes: "Cotizaciones", projects: "Proyectos", "project-templates": "Proyectos",
  tareas: "Tareas", recordatorios: "Recordatorios", bookings: "Citas", calendar: "Citas", catalog: "Inventario", ofertas: "Ofertas", expedientes: "Expedientes",
  cierres: "Cierres", contratos: "Contratos", rentas: "Crédito y rentas", charges: "Finanzas", expenses: "Finanzas", finances: "Finanzas", debts: "Finanzas",
  suppliers: "Proveedores", branches: "Sucursales", "modulo-insumos": "Insumos", pipeline: "Pipeline", pipelines: "Pipeline",
  segments: "Segmentos", broadcasts: "Difusiones", "email-campaigns": "Correo", email: "Correo", commercial: "Comercial",
  "service-orders": "Órdenes", hojas: "Hojas", volantes: "Volantes", publicaciones: "ADS", kb: "Agente IA", agent: "Agente IA", lab: "Agente IA",
  copilot: "Copiloto", inicio: "Copiloto", automations: "Automatizaciones", "automation-flows": "Automatizaciones",
  account: "Accesos", admin: "Sistema", integrations: "Ajustes", settings: "Ajustes", analytics: "Ajustes", prospects: "Contactos", media: "Bandeja",
};
export const AUDIT_ACCESS = "Accesos";
export const auditModule = (segment: string) => MODULE_OF[segment] ?? "Otro";
export const AUDIT_MODULES = [...new Set(Object.values(MODULE_OF)), "Equipo", "Otro"].sort((a, b) => a.localeCompare(b, "es"));

const FIELD: Record<string, string> = {
  name: "Nombre", title: "Título", status: "Estado", estado: "Estado", stageId: "Etapa", amount: "Monto", amountCents: "Monto", total: "Total",
  assignedUserId: "Responsable", assigneeId: "Responsable", phone: "Teléfono", waId: "WhatsApp", email: "Correo", priority: "Prioridad", prioridad: "Prioridad",
  startDate: "Inicio", endDate: "Entrega", startsAt: "Inicio", endsAt: "Fin", startAt: "Inicio", endAt: "Fin", dueDate: "Fecha límite", validUntil: "Vigencia",
  description: "Descripción", details: "Detalle", notes: "Notas", notas: "Notas", category: "Categoría", categoria: "Categoría", active: "Activo",
  costCents: "Costo", priceCents: "Precio", price: "Precio", unitPriceCents: "Precio por unidad", profitPercentBps: "Ganancia (centésimas de %)",
  archivedAt: "Archivado", deletedAt: "Eliminado", contactId: "Contacto", supplierId: "Proveedor", address: "Dirección", rfc: "RFC", completed: "Terminada",
  aiEnabled: "Respuesta con IA", quoteNumber: "Folio", currency: "Moneda", budgetPlannedCents: "Presupuesto", role: "Rol", unit: "Unidad", rating: "Calificación",
};
export const auditField = (field: string) => FIELD[field] ?? field.replace(/Cents$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (first) => first.toUpperCase());

export type AuditChange = { field: string; from: string | null; to: string | null };

/** Navegador y sistema en palabras; nunca adivina un modelo de teléfono. */
export function describeDevice(userAgent: string | null | undefined): { browser: string; system: string } {
  const ua = userAgent ?? "";
  const browser = /EdgA?\/|EdgiOS/.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox|FxiOS/.test(ua) ? "Firefox"
    : /CriOS|Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) || /iPhone|iPad/.test(ua) ? "Safari" : "Navegador desconocido";
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows"
    : /Macintosh|Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Equipo desconocido";
  return { browser, system };
}
export const deviceName = (userAgent: string | null | undefined) => {
  const { browser, system } = describeDevice(userAgent);
  return `${system} · ${browser}`;
};

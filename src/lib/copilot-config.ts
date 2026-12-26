/**
 * Fuentes que el copiloto de consulta puede leer para preparar cada respuesta.
 * La autorización real siempre se aplica en el servidor; estas preferencias no
 * conceden acceso fuera de la organización ni añaden capacidades de escritura.
 */
export const COPILOT_DATA_SOURCES = [
  { key: "metrics", label: "Métricas y dashboard", description: "KPIs agregados de ventas, conversaciones, marketing y finanzas." },
  { key: "pipeline", label: "Pipeline y prospectos", description: "Etapas, volumen y actividad de oportunidades." },
  { key: "contacts", label: "Clientes y fichas", description: "Datos de clientes y campos de calificación configurados." },
  { key: "conversations", label: "Conversaciones", description: "Últimas conversaciones y mensajes relevantes." },
  { key: "notes", label: "Notas e historial comercial", description: "Notas registradas por el equipo o el agente." },
  { key: "quotes", label: "Cotizaciones", description: "Estados, importes y datos comerciales de cotizaciones recientes." },
  { key: "finances", label: "Finanzas y cobranza", description: "Cargos pendientes, vencimientos y pagos registrados." },
  { key: "agenda", label: "Agenda y citas", description: "Citas futuras y configuración de disponibilidad." },
  { key: "projects_tasks", label: "Proyectos y tareas", description: "Estado de proyectos, tareas abiertas y vencimientos." },
  { key: "inventory", label: "Inventario y propiedades", description: "Productos, propiedades, disponibilidad, precios y características registradas." },
  { key: "offers", label: "Ofertas y negociaciones", description: "Ofertas inmobiliarias, contraofertas, estado y responsables." },
  { key: "rentas", label: "Crédito, rentas y cobranza", description: "Contratos, cargos, saldos y pagos asociados a clientes." },
  { key: "expedientes", label: "Expedientes", description: "Nombres de expedientes, carpetas y metadatos de documentos; no lee archivos PDF." },
  { key: "suppliers", label: "Proveedores", description: "Proveedores, categorías y términos comerciales; no incluye credenciales." },
  { key: "branches", label: "Sucursales", description: "Sucursales, ubicaciones y datos de contacto del negocio." },
  { key: "knowledge", label: "Documentos del negocio", description: "Archivos .md que administración cargó desde Inicio. Todo el equipo puede preguntar por ellos." },
  { key: "system_docs", label: "Guía del CRM", description: "Funcionamiento de módulos y relaciones documentadas del sistema." },
] as const;

export type CopilotDataSource = (typeof COPILOT_DATA_SOURCES)[number]["key"];
export type CopilotAccessMode = "selected" | "all";

/** Configuración inicial compatible con el contexto que ya tenía el copiloto. */
export const DEFAULT_COPILOT_SETTINGS = {
  accessMode: "all" as const,
  dataSources: COPILOT_DATA_SOURCES.map((source) => source.key) as CopilotDataSource[],
};

const knownSources = new Set<string>(COPILOT_DATA_SOURCES.map((source) => source.key));

export function normalizeCopilotDataSources(value: unknown): CopilotDataSource[] {
  if (!Array.isArray(value)) return [...DEFAULT_COPILOT_SETTINGS.dataSources];
  const sources = [...new Set(value.filter((item): item is CopilotDataSource =>
    typeof item === "string" && knownSources.has(item)
  ))];
  return sources.length ? sources : [...DEFAULT_COPILOT_SETTINGS.dataSources];
}

export function enabledCopilotDataSources(input: {
  accessMode: string;
  dataSources: unknown;
}): Set<CopilotDataSource> {
  if (input.accessMode === "all") return new Set(COPILOT_DATA_SOURCES.map((source) => source.key));
  return new Set(normalizeCopilotDataSources(input.dataSources));
}

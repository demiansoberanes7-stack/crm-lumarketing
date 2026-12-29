/**
 * Registro oficial de proveedores externos. Una sola lista para el servidor, el
 * panel «Servicios externos» y la documentación (docs/integraciones.md).
 *
 * Quien sume un proveedor lo declara aquí y habla con él mediante
 * `providerFetch` (src/server/providers/fetch.ts): así hereda tiempo límite,
 * medición, corte ante caídas y avisos. Una prueba impide usar `fetch` suelto.
 */
export const PROVIDER_CATEGORIES = {
  ia: "Inteligencia artificial",
  mensajeria: "Mensajería",
  calendario: "Calendario y reuniones",
  almacenamiento: "Almacenamiento",
  publicidad: "Publicidad y medición",
  mercado: "Portales e investigación",
  plataforma: "Avisos y seguridad",
} as const;
export type ProviderCategory = keyof typeof PROVIDER_CATEGORIES;

/**
 * Qué pasa cuando este servicio no responde:
 * - `automatico`: el CRM usa la alternativa solo, porque repetir no duplica nada.
 * - `manual`: hay otra opción, pero cambia una persona (podría duplicar mensajes o perder el hilo).
 * - `cola`: el trabajo se guarda y se reintenta cuando el servicio vuelve.
 * - `omitir`: esa parte se muestra vacía o con aviso; el resto del CRM sigue.
 */
export type Contingency = "automatico" | "manual" | "cola" | "omitir";

type Definition = {
  label: string;
  category: ProviderCategory;
  /** Qué deja de funcionar, en palabras de quien usa el CRM. */
  impact: string;
  action: string;
  contingency: Contingency;
  alternatives: string;
  /** Pantalla donde se configura; `null` si solo se cambia en el servidor. */
  settings: string | null;
};

export const PROVIDERS = {
  ai: { label: "IA principal", category: "ia", impact: "El agente de la Bandeja, el Copiloto y los textos con IA no responden.", action: "Revisa la clave y el saldo del proveedor en Ajustes, Agente IA. Con un proveedor de respaldo activo el CRM cambia solo.", contingency: "automatico", alternatives: "IA de respaldo configurada por el negocio", settings: "/settings/agent" },
  ai_backup: { label: "IA de respaldo", category: "ia", impact: "Si la IA principal falla, no habrá quien la sustituya.", action: "Prueba la conexión del respaldo en Ajustes, Agente IA.", contingency: "omitir", alternatives: "IA principal", settings: "/settings/agent" },
  transcription: { label: "Transcripción de voz", category: "ia", impact: "Las notas de voz se pueden escuchar, pero no traen su texto.", action: "Revisa que el servicio de transcripción esté encendido.", contingency: "cola", alternatives: "Otro servicio con la misma forma de OpenAI (TRANSCRIPTION_BASE_URL)", settings: null },
  meta: { label: "Meta (WhatsApp, Facebook y anuncios)", category: "mensajeria", impact: "No salen mensajes por WhatsApp de Meta ni se actualizan formularios, públicos y anuncios.", action: "Consulta metastatus.com. Si dice credenciales inválidas, vuelve a conectar la cuenta en Conexiones.", contingency: "manual", alternatives: "WhatsApp por Zernio o por WAHA", settings: "/settings/connections" },
  instagram: { label: "Instagram directo", category: "mensajeria", impact: "No salen mensajes por Instagram.", action: "Vuelve a conectar Instagram o usa la conexión de Zernio.", contingency: "manual", alternatives: "Instagram por Zernio", settings: "/settings/instagram" },
  zernio: { label: "Zernio", category: "mensajeria", impact: "No salen mensajes ni comentarios de los canales conectados por Zernio.", action: "Revisa la llave de Zernio en Conexiones.", contingency: "manual", alternatives: "Conexión directa con Meta, o WAHA para WhatsApp", settings: "/settings/connections" },
  waha: { label: "WAHA", category: "mensajeria", impact: "No salen mensajes por el WhatsApp conectado con código QR.", action: "Revisa que el servidor de WAHA esté encendido y la sesión conectada.", contingency: "manual", alternatives: "WhatsApp por Meta o por Zernio", settings: "/settings/waha" },
  google_oauth: { label: "Permisos de Google", category: "calendario", impact: "Calendar, Drive, Ads y Analytics no pueden renovar su permiso.", action: "Si continúa, vuelve a conectar la cuenta de Google.", contingency: "omitir", alternatives: "Ninguna: solo Google renueva sus permisos", settings: "/settings/google-datos" },
  google_calendar: { label: "Google Calendar", category: "calendario", impact: "Las citas se guardan en el CRM, pero no se copian al calendario ni reciben enlace de Meet.", action: "Vuelve a conectar el calendario en Ajustes.", contingency: "manual", alternatives: "Zoom, o citas sin enlace", settings: "/settings/google" },
  zoom: { label: "Zoom", category: "calendario", impact: "Las citas nuevas se guardan sin enlace de reunión.", action: "Revisa las credenciales de Zoom en Calendario.", contingency: "manual", alternatives: "Google Meet, o citas sin enlace", settings: "/settings/calendar" },
  google_drive: { label: "Google Drive y Hojas", category: "almacenamiento", impact: "Los respaldos externos no se guardan.", action: "Revisa la conexión en Rendimiento y respaldos.", contingency: "cola", alternatives: "Descarga manual del respaldo", settings: "/settings/performance" },
  google_ads: { label: "Google Ads", category: "publicidad", impact: "El Dashboard no actualiza el gasto ni se reportan ventas a Google.", action: "Revisa la conexión de Google en Ajustes.", contingency: "cola", alternatives: "Ninguna: es la fuente del dato", settings: "/settings/google-datos" },
  google_analytics: { label: "Google Analytics y Search Console", category: "publicidad", impact: "El Dashboard no muestra visitas de la página.", action: "Revisa la conexión de Google en Ajustes.", contingency: "omitir", alternatives: "Ninguna: es la fuente del dato", settings: "/settings/google-datos" },
  google_business: { label: "Google Business", category: "publicidad", impact: "No se actualizan reseñas ni la ficha del negocio.", action: "Vuelve a conectar Google Business.", contingency: "cola", alternatives: "Ninguna: es la fuente del dato", settings: "/settings/google-business" },
  mercado_libre: { label: "Mercado Libre", category: "mercado", impact: "No llegan preguntas ni pedidos nuevos.", action: "Vuelve a conectar Mercado Libre.", contingency: "cola", alternatives: "Ninguna: es la fuente del dato", settings: "/settings/mercado-libre" },
  google_trends: { label: "Google Trends", category: "mercado", impact: "Inteligencia de Mercado muestra tendencias incompletas.", action: "Suele ser un límite temporal; vuelve a intentar más tarde.", contingency: "automatico", alternatives: "SerpApi o Apify, si tienen clave", settings: "/settings/intel" },
  serpapi: { label: "SerpApi", category: "mercado", impact: "Google Trends se queda sin su primer sustituto.", action: "Revisa la clave y el saldo de SerpApi en Inteligencia.", contingency: "automatico", alternatives: "Google Trends o Apify", settings: "/settings/intel" },
  apify: { label: "Apify", category: "mercado", impact: "Google Trends se queda sin su segundo sustituto.", action: "Revisa la clave y el saldo de Apify en Inteligencia.", contingency: "automatico", alternatives: "Google Trends o SerpApi", settings: "/settings/intel" },
  google_suggest: { label: "Sugerencias de Google", category: "mercado", impact: "Inteligencia de Mercado no propone búsquedas relacionadas.", action: "Vuelve a intentar más tarde.", contingency: "omitir", alternatives: "Ninguna", settings: "/settings/intel" },
  youtube: { label: "YouTube", category: "mercado", impact: "Inteligencia de Mercado no muestra videos.", action: "Revisa la clave de YouTube en Inteligencia.", contingency: "omitir", alternatives: "Ninguna", settings: "/settings/intel" },
  denue: { label: "DENUE (INEGI)", category: "mercado", impact: "Inteligencia de Mercado no muestra negocios de la zona.", action: "Revisa la clave de INEGI en Inteligencia.", contingency: "omitir", alternatives: "Ninguna", settings: "/settings/intel" },
  google_maps: { label: "Enlaces de Google Maps", category: "mercado", impact: "Un enlace corto de Maps no se convierte en ubicación.", action: "Pega el enlace largo o escribe la dirección.", contingency: "manual", alternatives: "Escribir la dirección", settings: null },
  push: { label: "Avisos al teléfono", category: "plataforma", impact: "Los avisos llegan a la campana, pero no al teléfono.", action: "Se reintenta solo; si continúa, vuelve a activar los avisos en el equipo.", contingency: "cola", alternatives: "Campana y correo", settings: "/settings/notifications" },
  osv: { label: "Base pública de vulnerabilidades (OSV)", category: "plataforma", impact: "La revisión de seguridad no compara las librerías.", action: "Repite la revisión más tarde.", contingency: "omitir", alternatives: "Ninguna", settings: "/settings/security" },
} as const satisfies Record<string, Definition>;

export type ProviderId = keyof typeof PROVIDERS;
export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];
export const providerDefinition = (id: ProviderId): Definition => PROVIDERS[id];

export const CONTINGENCY_LABELS: Record<Contingency, string> = {
  automatico: "Cambia solo a la alternativa",
  manual: "Cambia una persona",
  cola: "Guarda y reintenta",
  omitir: "Esa parte queda en pausa",
};

/** Los ocho estados que pide la operación, más «sin uso». */
export const PROVIDER_STATES = {
  sin_uso: { label: "Sin uso reciente", tone: "neutral" },
  disponible: { label: "Disponible", tone: "success" },
  degradado: { label: "Degradado", tone: "warning" },
  desconectado: { label: "Desconectado", tone: "danger" },
  credenciales_invalidas: { label: "Credenciales inválidas", tone: "danger" },
  limite_alcanzado: { label: "Límite alcanzado", tone: "warning" },
  error_temporal: { label: "Error temporal", tone: "warning" },
  error_permanente: { label: "Error permanente", tone: "danger" },
  incompatible: { label: "Proveedor incompatible", tone: "danger" },
} as const;
export type ProviderState = keyof typeof PROVIDER_STATES;

/** Servicios de Google que el CRM sabe usar. Agregar uno no toca la autorización: solo se registra aquí. */
export const GOOGLE_SERVICES = {
  analytics: {
    label: "Google Analytics",
    description: "Visitas, usuarios y de dónde llegan a tu sitio.",
    scopes: ["https://www.googleapis.com/auth/analytics.readonly"],
    access: "lectura", resource: "Propiedad",
    apis: ["Google Analytics Data API", "Google Analytics Admin API"],
  },
  "search-console": {
    label: "Google Search Console",
    description: "Qué busca la gente en Google cuando encuentra tu sitio.",
    scopes: ["https://www.googleapis.com/auth/webmasters.readonly"],
    access: "lectura", resource: "Sitio",
    apis: ["Google Search Console API"],
  },
  ads: {
    label: "Google Ads",
    // Google no ofrece un permiso de solo lectura para Ads: se dice antes de que lo vea en su pantalla.
    description: "Cuánto inviertes y qué trae cada campaña. Google mostrará un permiso para administrar; el CRM solo consulta.",
    scopes: ["https://www.googleapis.com/auth/adwords"],
    access: "consulta", resource: "Cuenta",
    apis: ["Google Ads API"],
  },
  "ads-ventas": {
    label: "Ventas a Google Ads",
    description: "Le avisa a Google qué clics terminaron en venta y por cuánto, para que busque más gente así. Solo manda el clic, la fecha y el monto; nunca nombre, teléfono ni correo.",
    scopes: ["https://www.googleapis.com/auth/adwords", "https://www.googleapis.com/auth/datamanager"],
    access: "envío de conversiones", resource: "Conversión",
    apis: ["Google Ads API", "Data Manager API"],
  },
  "ads-calificados": {
    label: "Prospectos calificados a Google Ads",
    description: "Le avisa a Google qué clics llegaron a la etapa de calificado. Sirve cuando todavía hay pocas ventas. Tampoco manda datos personales.",
    scopes: ["https://www.googleapis.com/auth/adwords", "https://www.googleapis.com/auth/datamanager"],
    access: "envío de conversiones", resource: "Conversión",
    apis: ["Google Ads API", "Data Manager API"],
  },
} as const;
export type GoogleService = keyof typeof GOOGLE_SERVICES;
/** Las que mandan resultados a Google; las demás solo leen. */
export const GOOGLE_RESULT_SERVICES = ["ads-ventas", "ads-calificados"] as const satisfies GoogleService[];
export type GoogleResultService = (typeof GOOGLE_RESULT_SERVICES)[number];
export const isResultService = (service: GoogleService): service is GoogleResultService => (GOOGLE_RESULT_SERVICES as readonly string[]).includes(service);
export const GOOGLE_SERVICE_KEYS = Object.keys(GOOGLE_SERVICES) as GoogleService[];
export const isGoogleService = (value: unknown): value is GoogleService => typeof value === "string" && Object.hasOwn(GOOGLE_SERVICES, value);

const IDENTITY = ["openid", "email"];
/** Solo lo que piden los servicios activos más el que se agrega. Nada «por si acaso». */
export const scopesFor = (services: GoogleService[]): string[] => [...new Set([...IDENTITY, ...services.flatMap((key) => GOOGLE_SERVICES[key].scopes)])];
export const missingScopes = (granted: string, service: GoogleService): string[] => {
  const have = new Set(granted.split(/\s+/));
  return GOOGLE_SERVICES[service].scopes.filter((scope) => !have.has(scope));
};

export type GoogleConnectionStatus = "connected" | "needs_reauth" | "revoked" | "error";
export type GoogleFailure = "needs_reauth" | "scope" | "forbidden" | "api_disabled" | "quota" | "temporary" | "config" | "not_found" | "ads_access";

/** Qué debe hacer la persona, sin detalles técnicos. */
export const GOOGLE_FAILURES: Record<GoogleFailure, string> = {
  needs_reauth: "Google ya no acepta el permiso. Vuelve a conectar la cuenta.",
  scope: "Falta un permiso. Conecta de nuevo y deja marcadas todas las casillas.",
  forbidden: "Esa cuenta de Google no tiene acceso a este recurso. Pide acceso a quien lo administra o conecta otra cuenta.",
  api_disabled: "Falta activar esta función en Google Cloud. Le toca a quien opera el sistema; la guía está en docs/google.md.",
  quota: "Se alcanzó el límite de consultas de Google. Intenta más tarde.",
  temporary: "Google no respondió. Intenta otra vez en un momento.",
  config: "Falta configurar Google en el sistema.",
  ads_access: "Tu proyecto de Google Cloud solo tiene acceso de prueba a Google Ads. Pide el acceso «Explorer» en la página de Google Ads API de ese proyecto.",
  not_found: "Ese recurso ya no existe o cambió de nombre. Elige otro.",
};
/** Lo mismo cuando se conectó con el archivo JSON: ahí no hay cuenta que reconectar, sino clave y acceso por revisar. */
const FILE_FAILURES: Partial<Record<GoogleFailure, string>> = {
  needs_reauth: "Google ya no acepta ese archivo. Crea una clave nueva en Google Cloud y cárgala aquí.",
  forbidden: "Esa cuenta de servicio no tiene acceso a la propiedad. En Analytics, agrega su correo como Lector.",
  api_disabled: "Falta activar Analytics Data y Analytics Admin en Google Cloud, en el proyecto de ese archivo. Después de activarlas, espera unos minutos.",
};
export const failureText = (failure: GoogleFailure, file: boolean): string => (file && FILE_FAILURES[failure]) || GOOGLE_FAILURES[failure];
export const isRetryable = (failure: GoogleFailure) => failure === "temporary";

type ErrorBody = { error?: string | { message?: string; status?: string; errors?: { reason?: string }[]; details?: { reason?: string; errors?: { errorCode?: Record<string, string> }[] }[] } } | null;
export function classifyGoogleError(status: number, body: ErrorBody): GoogleFailure {
  const error = body?.error;
  if (typeof error === "string") {
    if (error === "invalid_grant") return "needs_reauth";
    if (error === "invalid_client" || error === "unauthorized_client") return "config";
  }
  const reasons = typeof error === "object" && error ? [error.status, ...(error.errors ?? []).map((item) => item.reason), ...(error.details ?? []).flatMap((item) => [item.reason, ...(item.errors ?? []).flatMap((each) => Object.values(each.errorCode ?? {}))])].filter(Boolean).join(" ") : "";
  if (/SERVICE_DISABLED|accessNotConfigured/i.test(reasons)) return "api_disabled";
  if (/CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION/.test(reasons)) return "ads_access";
  if (status === 429 || /RESOURCE_EXHAUSTED|rateLimitExceeded|quotaExceeded|RATE_LIMIT/i.test(reasons)) return "quota";
  if (/ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions/i.test(reasons)) return "scope";
  if (status === 401) return "needs_reauth";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  return status >= 500 ? "temporary" : "config";
}

export type GoogleResource = { id: string; name: string; group: string | null };
export type GoogleConnectionView = { id: string; email: string; status: GoogleConnectionStatus; message: string | null; services: GoogleService[]; /** Conectada con un archivo JSON, no con el botón. */ file: boolean };
export type GoogleServiceView = { service: GoogleService; connectionId: string; resourceId: string | null; resourceName: string | null; lastSyncAt: string | null; permission: boolean };

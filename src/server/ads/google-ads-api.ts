/**
 * Versión de la API de Google Ads, en un solo lugar. Google apaga cada versión
 * cerca de un año después de publicarla: la 26 deja de responder en noviembre
 * de 2027 (developers.google.com/google-ads/api/docs/sunset-dates).
 */
export const GOOGLE_ADS_API_VERSION = "v26";

const BASE_URL = `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}`;

/** Consulta de solo lectura sobre una cuenta. */
export const googleAdsSearchUrl = (customerId: string) => `${BASE_URL}/customers/${customerId}/googleAds:searchStream`;

/**
 * El permiso ya no viaja en un developer token (retirado el 9 de septiembre de
 * 2026): lo da el proyecto de Google Cloud dueño del Client ID.
 */
export function googleAdsHeaders(accessToken: string, customerId: string): Record<string, string> {
  return {
    authorization: `Bearer ${accessToken}`,
    "login-customer-id": customerId,
    "content-type": "application/json",
  };
}

type Failure = { error?: { message?: unknown; details?: Array<{ errors?: Array<{ errorCode?: Record<string, unknown>; message?: unknown }> }> } };

/** Códigos que manda Google Ads; `searchStream` envuelve el error en una lista. */
function errorCodes(body: unknown): string[] {
  const failure = (Array.isArray(body) ? body[0] : body) as Failure | null;
  return (failure?.error?.details ?? [])
    .flatMap((detail) => detail.errors ?? [])
    .flatMap((item) => Object.values(item.errorCode ?? {}))
    .filter((code): code is string => typeof code === "string");
}

/** Qué hacer para arreglarlo, en palabras de quien conecta la cuenta. */
export function googleAdsErrorMessage(status: number, body: unknown): string {
  const codes = errorCodes(body);
  if (codes.includes("CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION")) {
    return "Tu proyecto de Google Cloud solo tiene acceso de prueba. Pide el acceso «Explorer» o «Basic» en la página de Google Ads API de ese proyecto.";
  }
  if (codes.includes("UNSUPPORTED_VERSION")) return "Google ya apagó la versión de Google Ads que usa el CRM. Avisa a soporte.";
  if (codes.includes("USER_PERMISSION_DENIED")) return "Quien autorizó no tiene acceso a esa cuenta de Google Ads. Revisa el Customer ID.";
  if (codes.includes("CUSTOMER_NOT_ENABLED")) return "Esa cuenta de Google Ads está cancelada o todavía no se activa.";
  if (status === 401) return "Google pide autorizar de nuevo la cuenta de Google Ads.";
  if (status === 403) return "Google negó el acceso. Revisa que la API de Google Ads esté encendida en tu proyecto de Google Cloud y que autorizaste el permiso adwords.";
  if (status === 429) return "Google Ads llegó al límite de consultas por hoy. Se vuelve a intentar más tarde.";
  return `Google Ads respondió HTTP ${status}${codes.length ? ` (${codes.join(", ")})` : ""}.`;
}

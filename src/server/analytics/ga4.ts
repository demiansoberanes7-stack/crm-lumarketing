import { providerFetch } from "@/server/providers/fetch";
import { createHash } from "node:crypto";
import { googleApi, type GoogleTarget } from "@/server/google/api";
import { serviceLink } from "@/server/google/connections";
import { signServiceJwt } from "@/server/google/service-account";
import { dashboardRange } from "@/server/dashboard/metrics";

/**
 * Cliente de Google Analytics 4 (Data API) por REST directo, sin SDK.
 *
 * La constitución no admite dependencias nuevas para conectores, así que el
 * acceso se hace con un JWT RS256 firmado a mano (service account) contra el
 * endpoint de intercambio de Google y de ahí a la Data API v1beta.
 *
 * Credenciales: `serviceAccountJson` (el JSON descargado de Google Cloud con
 * `client_email` y `private_key`) + `propertyId` de la propiedad GA4. La
 * service account necesita el rol *Observador de datos* en la propiedad.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const DATA_URL = "https://analyticsdata.googleapis.com/v1beta";
const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
/** Margen para que el token no expire en vuelo. */
const TOKEN_TTL_S = 3600;
const TOKEN_EXPIRY_MARGIN_MS = 60_000;
/**
 * Cortes por petición. Sin ellos, un Google colgado deja el botón de prueba y
 * el dashboard de marketing esperando indefinidamente: el token tarda poco, el
 * reporte puede ser lento, ninguno merece esperar para siempre.
 */
const TOKEN_TIMEOUT_MS = 15_000;
const REPORT_TIMEOUT_MS = 30_000;

/**
 * `grant_type` del intercambio JWT → token.
 *
 * Google exige el valor COMPLETO (`urn:ietf:params:oauth:grant-type:jwt-bearer`).
 * Con el apócrifo `jwt-bearer` responde 400 `invalid_grant` /
 * "Invalid grant_type: jwt-bearer" y ni la prueba de conexión ni el dashboard
 * de marketing podían leer nada.
 */
const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

export interface Ga4ServiceAccount {
  propertyId: string;
  serviceAccountJson: string;
}
/** `oauth`: lo conectado en Ajustes → Google, con cuenta o con archivo. Lo otro es el JSON que ya estaba en Marketing. */
export type Ga4Credentials = Ga4ServiceAccount | { propertyId: string; oauth: GoogleTarget };

/** Con qué se lee Analytics. Si hay cuenta conectada, esa manda, aunque falle: cambiar de camino escondería el problema. */
export async function resolveGa4(organizationId: string, credentials: Record<string, unknown>): Promise<Ga4Credentials | null> {
  const link = await serviceLink(organizationId, "analytics");
  if (link) return link.resourceId ? { propertyId: link.resourceId, oauth: { organizationId, connectionId: link.connectionId, service: "analytics", file: link.file } } : null;
  return parseGa4Credentials(credentials);
}

export interface Ga4Metrics {
  sessions: number;
  users: number;
  newUsers: number;
  bounceRate: number;
  sources: Array<{ name: string; sessions: number }>;
  daily: Array<{ date: string; sessions: number }>;
  /** Top de ciudades por sesiones (últimos 30 días). */
  cities: Array<{ name: string; region: string; sessions: number }>;
  /** Primera página de cada visita. */
  landings: Array<{ path: string; sessions: number }>;
  campaigns: Array<{ name: string; source: string; sessions: number }>;
  /** Cuántas veces pasó cada evento medido en el sitio. */
  events: Array<{ name: string; count: number }>;
  /** Lo que Google no entregó en esta lectura: se dice, no se muestra en cero. */
  missing: string[];
}

export class Ga4Error extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Ga4Error";
  }
}

/** Extrae y valida las credenciales guardadas; null si están incompletas. */
export function parseGa4Credentials(credentials: Record<string, unknown>): Ga4ServiceAccount | null {
  const propertyId = credentials.propertyId;
  const raw = credentials.serviceAccountJson ?? credentials.serviceAccountKey;
  if (typeof propertyId !== "string" || !propertyId.trim()) return null;
  if (typeof raw !== "string" || !raw.trim()) return null;
  return { propertyId: propertyId.trim(), serviceAccountJson: raw };
}

export type Ga4ConnectionState = { status: "disconnected" | "configured"; message?: string };

/**
 * Estado del Hub ANTES de intentar leer datos.
 *
 * Un Property ID guardado sin la service account no es "Desconectado": hay una
 * configuración a medias y la tarjeta tiene que decir exactamente qué falta, no
 * mandar al usuario a empezar de cero.
 */
export function ga4ConnectionState(credentials: Record<string, unknown>): Ga4ConnectionState {
  if (parseGa4Credentials(credentials)) return { status: "configured" };
  const propertyId = credentials.propertyId;
  if (typeof propertyId !== "string" || !propertyId.trim()) return { status: "disconnected" };
  return {
    status: "configured",
    message: "Conecta tu cuenta en Ajustes → Google: Analytics y Search Console.",
  };
}

function parseServiceAccount(json: string): ServiceAccount {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Ga4Error("El JSON de la service account no es válido");
  }
  const account = parsed as Partial<ServiceAccount>;
  if (typeof account.client_email !== "string" || typeof account.private_key !== "string") {
    throw new Ga4Error("El JSON falta `client_email` o `private_key` (usa el archivo completo de la service account)");
  }
  return { client_email: account.client_email, private_key: account.private_key };
}

/** Huella de la credencial completa: sin poseerla no se llega a lo que otro dejó en caché. */
function credentialKey(...secret: string[]): string {
  return createHash("sha256").update(JSON.stringify(secret)).digest("hex");
}

/** Caché mínima de tokens por credencial. */
type TokenEntry = { token: string; expiresAt: number };
const tokenCache = new Map<string, TokenEntry>();

/**
 * Caché de métricas por credencial+propiedad+período (TTL corto). El dashboard se abre
 * y se recarga constantemente; sin esto cada visita dispara 4 reports a la
 * Data API y se agota la cuota gratis. TTL de 5 min: suficiente para que un
 * refresco no reconsulte, corto para no mostrar datos muy viejos.
 */
type MetricsEntry = { value: Ga4Metrics; expiresAt: number };
const metricsCache = new Map<string, MetricsEntry>();
const METRICS_TTL_MS = 5 * 60 * 1000;

type TokenFailure = { error?: string; error_description?: string };

/**
 * Traduce el rechazo del canjear a lo que el dueño puede ARREGLAR.
 *
 * El texto crudo de Google está en inglés y describe el protocolo, no la causa
 * práctica: "Invalid JWT: signature verification failed" significa que la
 * `private_key` del JSON no corresponde al cliente_email — otra vez casi siempre
 * por pegar el JSON a medias o con los `\n` convertidos.
 */
function tokenErrorMessage(status: number, payload: TokenFailure | null): string {
  const detail = [payload?.error, payload?.error_description].filter(Boolean).join(": ");
  const low = detail.toLowerCase();
  const hint =
    low.includes("signature") || low.includes("private key") || low.includes("invalid jwt")
      ? "La `private_key` del JSON no sirve para firmar: revisa que esté completa y con sus saltos de línea."
      : payload?.error === "invalid_client" || payload?.error === "unauthorized_client"
        ? "Google no reconoce esa service account para pedir tokens."
        : null;
  const raw = detail || `Google rechazó las credenciales (HTTP ${status})`;
  return hint ? `${hint} (${raw})` : raw;
}

/** `fetch` con corte: nunca deja una petición abierta para siempre. */
async function boundedFetch(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  try {
    return await providerFetch("google_analytics", url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new Ga4Error(
      timedOut
        ? `Google no respondió en ${Math.round(timeoutMs / 1000)} s`
        : `No se pudo contactar a Google: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

async function getAccessToken(account: ServiceAccount): Promise<string> {
  const cacheKey = credentialKey(account.client_email, account.private_key);
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt - Date.now() > TOKEN_EXPIRY_MARGIN_MS) return cached.token;

  const body = new URLSearchParams({ grant_type: JWT_BEARER_GRANT, assertion: signServiceJwt(account, SCOPE) });
  const response = await boundedFetch(
    TOKEN_URL,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    },
    TOKEN_TIMEOUT_MS
  );
  const payload = (await response.json().catch(() => null)) as (TokenFailure & { access_token?: string }) | null;
  if (!response.ok || !payload?.access_token) {
    throw new Ga4Error(tokenErrorMessage(response.status, payload));
  }
  tokenCache.set(cacheKey, {
    token: payload.access_token,
    expiresAt: Date.now() + TOKEN_TTL_S * 1000,
  });
  return payload.access_token;
}

interface RunReportResponse {
  rows?: Array<{ dimensionValues: Array<{ value: string }>; metricValues: Array<{ value: string }> }>;
  metadata?: { currencyCode?: string };
}

async function runReport(
  creds: Ga4Credentials,
  body: Record<string, unknown>
): Promise<RunReportResponse> {
  if ("oauth" in creds) return googleApi<RunReportResponse>(creds.oauth, "data", `/v1beta/properties/${encodeURIComponent(creds.propertyId)}:runReport`, body);
  const account = parseServiceAccount(creds.serviceAccountJson);
  const token = await getAccessToken(account);
  const response = await boundedFetch(
    `${DATA_URL}/properties/${encodeURIComponent(creds.propertyId)}:runReport`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
    },
    REPORT_TIMEOUT_MS
  );
  const payload = (await response.json().catch(() => null)) as
    | (RunReportResponse & { error?: { message?: string } })
    | null;
  if (!response.ok) {
    const detail = payload?.error?.message || `Google Analytics Data API respondió ${response.status}`;
    // 403 suele ser permiso de la propiedad y no credencial mala: decirlo
    // ahorra el ciclo "revisar el JSON" cuando lo que falta es el rol.
    throw new Ga4Error(
      response.status === 403
        ? `Sin permiso sobre la propiedad ${creds.propertyId}: dale el rol Observador de datos (o Analytics Data Viewer) a la service account. (${detail})`
        : detail
    );
  }
  return payload ?? {};
}

function number(value: string | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Prueba de conexión: corre un reporte mínimo (últimos 7 días, 1 fila). */
export async function testGa4Connection(creds: Ga4Credentials): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  try {
    const today = new Date();
    const from = new Date(today.getTime() - 7 * 86_400_000);
    const report = await runReport(creds, {
      dateRanges: [{ startDate: isoDate(from), endDate: isoDate(today) }],
      metrics: [{ name: "sessions" }],
      limit: 1,
    });
    const sessions = number(report.rows?.[0]?.metricValues?.[0]?.value);
    return {
      ok: true,
      message: `Conectado a la propiedad ${creds.propertyId}: ${sessions} sesiones en los últimos 7 días.`,
    };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Lee las métricas que promete la UI: sesiones, usuarios, tasa de rebote,
 * fuentes de tráfico, la serie diaria de sesiones y el top de ciudades,
 * acotadas al período del tablero (7d/30d/90d/1y).
 */
export async function readGa4Metrics(creds: Ga4Credentials, period = "30d"): Promise<Ga4Metrics> {
  const cacheKey = `${"oauth" in creds ? `${creds.oauth.organizationId}:${creds.oauth.connectionId}` : credentialKey(creds.serviceAccountJson)}:${creds.propertyId}:${period}`;
  const cached = metricsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const { from, to } = dashboardRange(period);
  const dateRange = { startDate: isoDate(from), endDate: isoDate(to) };
  const days = Math.max(1, Math.ceil((to.getTime() - from.getTime()) / 86_400_000) + 1);

  // allSettled (no all): si un reporte falla por cuota o un campo inválido,
  // los demás siguen y el dashboard muestra lo que sí se pudo leer.
  const [totals, bySource, daily, byCity, byLanding, byCampaign, byEvent] = await Promise.allSettled([
    runReport(creds, {
      dateRanges: [dateRange],
      metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "newUsers" }, { name: "bounceRate" }],
      limit: 1,
    }),
    runReport(creds, {
      dateRanges: [dateRange],
      dimensions: [{ name: "sessionDefaultChannelGroup" }],
      metrics: [{ name: "sessions" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 8,
    }),
    runReport(creds, {
      dateRanges: [dateRange],
      dimensions: [{ name: "date" }],
      metrics: [{ name: "sessions" }],
      orderBys: [{ dimension: { dimensionName: "date" } }],
      limit: days + 1,
    }),
    runReport(creds, {
      dateRanges: [dateRange],
      dimensions: [{ name: "city" }, { name: "region" }],
      metrics: [{ name: "sessions" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 10,
    }),
    runReport(creds, {
      dateRanges: [dateRange],
      dimensions: [{ name: "landingPage" }],
      metrics: [{ name: "sessions" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 10,
    }),
    runReport(creds, {
      dateRanges: [dateRange],
      dimensions: [{ name: "sessionCampaignName" }, { name: "sessionSourceMedium" }],
      metrics: [{ name: "sessions" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 15,
    }),
    runReport(creds, {
      dateRanges: [dateRange],
      dimensions: [{ name: "eventName" }],
      metrics: [{ name: "eventCount" }],
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
      limit: 15,
    }),
  ]);
  // Sin los totales no hay lectura: un cero parecería un dato de Google.
  if (totals.status === "rejected") throw totals.reason;
  const rowsOf = (result: PromiseSettledResult<RunReportResponse>) => (result.status === "fulfilled" ? result.value.rows ?? [] : []);
  const missing = ([["Fuentes", bySource], ["Sesiones por día", daily], ["Ciudades", byCity], ["Páginas de entrada", byLanding], ["Campañas", byCampaign], ["Eventos", byEvent]] as const)
    .flatMap(([name, result]) => (result.status === "rejected" ? [name] : []));

  const totalsRow = totals.value.rows?.[0]?.metricValues ?? [];
  const sourceRows = bySource.status === "fulfilled" ? bySource.value.rows ?? [] : [];
  const dailyRows = daily.status === "fulfilled" ? daily.value.rows ?? [] : [];
  const cityRows = byCity.status === "fulfilled" ? byCity.value.rows ?? [] : [];

  const value: Ga4Metrics = {
    sessions: number(totalsRow[0]?.value),
    users: number(totalsRow[1]?.value),
    newUsers: number(totalsRow[2]?.value),
    bounceRate: number(totalsRow[3]?.value),
    sources: sourceRows.map((row) => ({
      name: row.dimensionValues[0]?.value || "(sin canal)",
      sessions: number(row.metricValues[0]?.value),
    })),
    daily: dailyRows.map((row) => ({
      date: row.dimensionValues[0]?.value || "",
      sessions: number(row.metricValues[0]?.value),
    })),
    cities: cityRows
      .map((row) => ({
        name: row.dimensionValues[0]?.value || "",
        region: row.dimensionValues[1]?.value || "",
        sessions: number(row.metricValues[0]?.value),
      }))
      // GA4 reporta "(not set)" cuando no puede geolocalizar: no es una ciudad.
      .filter((c) => c.name && c.name !== "(not set)"),
    landings: rowsOf(byLanding).map((row) => ({ path: row.dimensionValues?.[0]?.value || "/", sessions: number(row.metricValues[0]?.value) })).filter((row) => row.path !== "(not set)"),
    // Directo, orgánico y referencia llegan entre paréntesis: no son campañas.
    campaigns: rowsOf(byCampaign).map((row) => ({ name: row.dimensionValues?.[0]?.value ?? "", source: row.dimensionValues?.[1]?.value ?? "", sessions: number(row.metricValues[0]?.value) })).filter((row) => row.name && !row.name.startsWith("(")),
    events: rowsOf(byEvent).map((row) => ({ name: row.dimensionValues?.[0]?.value ?? "", count: number(row.metricValues[0]?.value) })).filter((row) => row.name),
    missing,
  };

  metricsCache.set(cacheKey, { value, expiresAt: Date.now() + METRICS_TTL_MS });
  return value;
}

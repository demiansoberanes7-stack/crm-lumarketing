import { providerFetch } from "@/server/providers/fetch";
import { getEnv } from "@/lib/env";

/**
 * Lector de Meta Ads Insights a nivel campaña.
 *
 * Devuelve los componentes atómicos que Meta reporta (gasto, impresiones,
 * alcance, clics, conversiones y video/reels). Las razones (CTR, CPC, CPM,
 * ROAS, frecuencia, retención) NO se calculan aquí: se recalculan al consultar
 * para que la agregación por selección múltiple sea correcta.
 *
 * El token SIEMPRE viaja en el header Authorization, nunca en la query (las
 * URLs con access_token se filtran en logs de proxies/CDNs/referers).
 */

export interface RawAction {
  action_type?: string;
  value?: string;
}

export interface NormalizedMetaCampaignInsight {
  campaignExternalId: string;
  campaignName: string | null;
  campaignObjective: string | null;
  status: string | null;
  dateStart: string | null;
  dateStop: string | null;
  currency: string;
  spendCents: number;
  impressions: number;
  reach: number;
  clicks: number;
  uniqueClicks: number;
  conversions: number;
  conversionValueCents: number;
  videoViews: number;
  thruplay: number;
  videoPlays: number;
  uniqueVideoViews: number;
  videoPlays2s: number;
  avgWatchTimeMs: number;
  videoP25: number;
  videoP50: number;
  videoP75: number;
  videoP100: number;
  actions: RawAction[] | null;
  raw: unknown;
}

interface GraphInsight {
  campaign_id?: string;
  campaign_name?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  unique_clicks?: string;
  actions?: RawAction[];
  action_values?: RawAction[];
  account_currency?: string;
  video_thruplay_watched_actions?: string | RawAction[];
  video_play_actions?: string | RawAction[];
  unique_video_continuous_2_sec_watched_actions?: string | RawAction[];
  video_continuous_2_sec_watched_actions?: string | RawAction[];
  video_avg_time_watched_actions?: string | RawAction[];
  video_p25_watched_actions?: RawAction[];
  video_p50_watched_actions?: RawAction[];
  video_p75_watched_actions?: RawAction[];
  video_p100_watched_actions?: RawAction[];
  date_start?: string;
  date_stop?: string;
  [key: string]: unknown;
}

interface GraphCampaign {
  id?: string;
  name?: string;
  objective?: string;
  status?: string;
}

export interface MetaCredentials {
  accessToken?: string;
  adAccountId?: string;
  currency?: string;
}

function num(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Suma los `value` de un arreglo de acciones que cumplan el predicado. */
function sumActions(actions: RawAction[] | undefined, predicate: (type: string) => boolean): number {
  if (!Array.isArray(actions)) return 0;
  return actions.reduce((total, action) => {
    const type = action?.action_type ?? "";
    return predicate(type) ? total + num(action?.value) : total;
  }, 0);
}

/**
 * Meta reporta el mismo hecho varias veces: `lead` ya incluye los leads del
 * píxel y los de formularios de Facebook, que además llegan por separado.
 * Por eso se usa el total si viene y las partes solo cuando falta.
 */
const PURCHASES = { total: "purchase", parts: ["offsite_conversion.fb_pixel_purchase", "onsite_conversion.purchase"] };
const RESULT_GROUPS = [
  { total: "lead", parts: ["offsite_conversion.fb_pixel_lead", "onsite_conversion.lead_grouped"] },
  PURCHASES,
  { total: "complete_registration", parts: ["offsite_conversion.fb_pixel_complete_registration"] },
];

function groupTotal(actions: RawAction[] | undefined, group: { total: string; parts: string[] }): number {
  if (!Array.isArray(actions)) return 0;
  return actions.some((action) => action?.action_type === group.total)
    ? sumActions(actions, (type) => type === group.total)
    : sumActions(actions, (type) => group.parts.includes(type));
}

/** Leads, compras y registros, sin contar dos veces el mismo. */
export function countResults(actions: RawAction[] | undefined): number {
  return RESULT_GROUPS.reduce((total, group) => total + groupTotal(actions, group), 0);
}

/**
 * Conversaciones que empezaron por el anuncio (WhatsApp, Messenger o
 * Instagram). Va aparte de los resultados: quien escribe y luego deja sus
 * datos contaría dos veces. Acepta el jsonb guardado en `campaign_insight`.
 */
export function countConversations(actions: unknown): number {
  return Array.isArray(actions)
    ? sumActions(actions as RawAction[], (type) => type === "onsite_conversion.messaging_conversation_started_7d")
    : 0;
}

/** Acepta campos que Meta devuelve como string o como arreglo [{value}]. */
function firstValue(value: string | RawAction[] | undefined): number {
  if (Array.isArray(value)) return num(value[0]?.value);
  return num(value);
}

function buildGraphRoot(): string {
  const env = getEnv();
  const base = env.META_GRAPH_BASE_URL.replace(/\/+$/, "");
  const version = env.META_GRAPH_API_VERSION.replace(/^\/+|\/+$/g, "");
  return `${base}/${version}`;
}

async function graphFetch(url: URL, accessToken: string): Promise<{ ok: true; data: unknown } | { ok: false; status: number; detail: string }> {
  const response = await providerFetch("meta", url, {
    cache: "no-store",
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    return { ok: false, status: response.status, detail: detail.slice(0, 500) };
  }
  return { ok: true, data: await response.json().catch(() => ({})) };
}

export function normalizeAccountId(raw: string): string {
  return raw.startsWith("act_") ? raw : `act_${raw}`;
}

const BASE_INSIGHT_FIELDS = [
  "campaign_id",
  "campaign_name",
  "account_currency",
  "spend",
  "impressions",
  "reach",
  "clicks",
  "actions",
  "action_values",
  "video_play_actions",
  "video_continuous_2_sec_watched_actions",
  "video_avg_time_watched_actions",
  "video_p25_watched_actions",
  "video_p50_watched_actions",
  "video_p75_watched_actions",
  "video_p100_watched_actions",
  "date_start",
  "date_stop",
];

// Están en el SDK oficial de Meta pero no en su documentación pública. Un solo
// campo desconocido hace que Meta rechace la consulta ENTERA (code 100), así
// que estos se quitan y se repite antes de perder el gasto y los clics.
const OPTIONAL_INSIGHT_FIELDS = [
  "unique_clicks",
  "video_thruplay_watched_actions",
  "unique_video_continuous_2_sec_watched_actions",
];

const PAGE_SIZE = 200;
/** Tope de seguridad: 10 000 filas son más de 300 campañas activas 30 días. */
const MAX_PAGES = 50;

type GraphResult<T> = { ok: true; data: T } | { ok: false; status: number; detail: string };

/**
 * Recorre todas las páginas de una lista de Graph. Usa el cursor y no la URL
 * `paging.next`, porque esa puede traer el token en la query.
 */
async function graphFetchAll<T>(url: URL, accessToken: string): Promise<GraphResult<T[]>> {
  const rows: T[] = [];
  const pageUrl = new URL(url);
  pageUrl.searchParams.set("limit", String(PAGE_SIZE));
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await graphFetch(pageUrl, accessToken);
    if (!result.ok) return result;
    const body = result.data as {
      data?: T[];
      paging?: { next?: string; cursors?: { after?: string } };
    };
    rows.push(...(body.data ?? []));
    const after = body.paging?.cursors?.after;
    if (!body.paging?.next || !after) return { ok: true, data: rows };
    pageUrl.searchParams.set("after", after);
  }
  // Guardar solo una parte mostraría un gasto menor al real sin avisar.
  return { ok: false, status: 0, detail: "La cuenta tiene más campañas de las que el CRM puede leer de una vez." };
}

function graphErrorCode(detail: string): number | null {
  const match = /"code"\s*:\s*(\d+)/.exec(detail);
  return match ? Number(match[1]) : null;
}

function buildInsightsUrl(graphRoot: string, accountId: string, fields: string[], datePreset: string): URL {
  const url = new URL(`${graphRoot}/${accountId}/insights`);
  url.search = new URLSearchParams({
    fields: fields.join(","),
    level: "campaign",
    time_increment: "1",
    date_preset: datePreset,
  }).toString();
  return url;
}

/**
 * Lee las insights diarias por campaña y el metadato (objetivo/estado) de las
 * campañas de la cuenta. `datePreset` controla la ventana (last_30d, etc.).
 */
export async function fetchMetaCampaignInsights(
  credentials: MetaCredentials,
  options: { datePreset?: string } = {}
): Promise<
  | { ok: true; campaigns: NormalizedMetaCampaignInsight[] }
  | { ok: false; status: number; detail: string }
> {
  const accessToken = credentials.accessToken;
  const rawAccountId = credentials.adAccountId;
  if (!accessToken || !rawAccountId) {
    return { ok: false, status: 401, detail: "Credenciales de Meta Ads incompletas (falta accessToken o adAccountId)." };
  }

  const accountId = normalizeAccountId(rawAccountId);
  const graphRoot = buildGraphRoot();
  const datePreset = options.datePreset ?? "last_30d";

  const campaignsUrl = new URL(`${graphRoot}/${accountId}/campaigns`);
  campaignsUrl.search = new URLSearchParams({ fields: "id,name,objective,status" }).toString();

  const fetchInsights = async (): Promise<GraphResult<GraphInsight[]>> => {
    let optional = OPTIONAL_INSIGHT_FIELDS;
    for (;;) {
      const result = await graphFetchAll<GraphInsight>(
        buildInsightsUrl(graphRoot, accountId, [...BASE_INSIGHT_FIELDS, ...optional], datePreset),
        accessToken
      );
      if (result.ok || optional.length === 0 || graphErrorCode(result.detail) !== 100) return result;
      const kept = optional.filter((field) => !new RegExp(`\\b${field}\\b`).test(result.detail));
      optional = kept.length < optional.length ? kept : [];
    }
  };

  const [insightsResult, campaignsResult] = await Promise.all([
    fetchInsights(),
    graphFetchAll<GraphCampaign>(campaignsUrl, accessToken),
  ]);

  if (!insightsResult.ok) {
    return { ok: false, status: insightsResult.status, detail: insightsResult.detail };
  }

  // Metadato de campaña es best-effort: si falla, seguimos solo con las insights.
  const metaById = new Map<string, GraphCampaign>();
  if (campaignsResult.ok) {
    for (const c of campaignsResult.data) {
      if (c.id) metaById.set(c.id, c);
    }
  }

  const rows = insightsResult.data;

  const campaigns = rows
    .filter((row) => typeof row.campaign_id === "string" && row.campaign_id.length > 0)
    .map((row) => {
      const meta = metaById.get(row.campaign_id!) ?? {};
      const actions = Array.isArray(row.actions) ? row.actions : null;
      return {
        campaignExternalId: row.campaign_id!,
        campaignName: row.campaign_name ?? meta.name ?? null,
        campaignObjective: meta.objective ?? null,
        status: meta.status ?? null,
        dateStart: row.date_start ?? null,
        dateStop: row.date_stop ?? null,
        currency: row.account_currency || credentials.currency || "MXN",
        spendCents: Math.round(num(row.spend) * 100),
        impressions: num(row.impressions),
        reach: num(row.reach),
        clicks: num(row.clicks),
        uniqueClicks: num(row.unique_clicks),
        conversions: Math.round(countResults(row.actions)),
        conversionValueCents: Math.round(groupTotal(row.action_values, PURCHASES) * 100),
        // Las vistas de 3 segundos llegan como acción, no como campo propio.
        videoViews: sumActions(row.actions, (type) => type === "video_view"),
        thruplay: firstValue(row.video_thruplay_watched_actions),
        videoPlays: firstValue(row.video_play_actions),
        uniqueVideoViews: firstValue(row.unique_video_continuous_2_sec_watched_actions),
        videoPlays2s: firstValue(row.video_continuous_2_sec_watched_actions),
        avgWatchTimeMs: Math.round(firstValue(row.video_avg_time_watched_actions) * 1000),
        videoP25: sumActions(row.video_p25_watched_actions, () => true),
        videoP50: sumActions(row.video_p50_watched_actions, () => true),
        videoP75: sumActions(row.video_p75_watched_actions, () => true),
        videoP100: sumActions(row.video_p100_watched_actions, () => true),
        actions,
        raw: row,
      } satisfies NormalizedMetaCampaignInsight;
    });

  return { ok: true, campaigns };
}

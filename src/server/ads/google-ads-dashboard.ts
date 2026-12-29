import { providerFetch } from "@/server/providers/fetch";
import { dashboardRange } from "@/server/dashboard/metrics";
import { linkTouches, saveAdTree } from "@/server/attribution/ad-tree";
import { getIntegration } from "@/server/integrations";
import { adsSearch, campaignQuery, inUse, type AdsCampaignRow } from "@/server/google/ads";
import { markSynced, serviceLink } from "@/server/google/connections";
import { recordSync } from "@/server/sync-state";
import { googleAdsErrorMessage, googleAdsHeaders, googleAdsSearchUrl } from "./google-ads-api";

type GoogleAdsCredentials = {
  customerId?: unknown;
  clientId?: unknown;
  clientSecret?: unknown;
  refreshToken?: unknown;
};

export type GoogleAdsDashboardMetrics = {
  campaigns: Array<{
    id: string;
    name: string;
    spend: number;
    impressions: number;
    clicks: number;
    conversions: number;
    conversionValue: number;
  }>;
  totals: {
    spend: number;
    impressions: number;
    clicks: number;
    conversions: number;
    conversionValue: number;
    ctr: number | null;
    cpc: number | null;
    roas: number | null;
  };
  currency: string;
};

export type GoogleAdsDashboardResult = {
  status: "connected" | "configured" | "disconnected" | "error";
  message?: string;
  metrics: GoogleAdsDashboardMetrics | null;
};

const cache = new Map<string, { expiresAt: number; result: GoogleAdsDashboardResult }>();
const CACHE_TTL_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 20_000;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizeCustomerId(value: string): string | null {
  const digits = value.replaceAll("-", "");
  return /^\d{10}$/.test(digits) ? digits : null;
}

async function jsonFetch(url: string, init: RequestInit) {
  const response = await providerFetch("google_ads", url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const body = await response.json().catch(() => null) as unknown;
  return { response, body };
}

/** Con las claves pegadas a mano en Marketing. */
async function readWithKeys(credentials: GoogleAdsCredentials, query: string): Promise<AdsCampaignRow[]> {
  const customerId = text(credentials.customerId);
  const clientId = text(credentials.clientId);
  const clientSecret = text(credentials.clientSecret);
  const refreshToken = text(credentials.refreshToken);
  if (!customerId || !clientId || !clientSecret || !refreshToken) {
    throw new Error("Falta el Refresh Token de Google Ads; las credenciales guardadas no permiten leer métricas.");
  }
  const normalizedCustomerId = normalizeCustomerId(customerId);
  if (!normalizedCustomerId) throw new Error("El Customer ID de Google Ads no tiene 10 dígitos.");

  const tokenResponse = await jsonFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }).toString(),
  });
  const tokenBody = tokenResponse.body as { access_token?: unknown; error?: unknown } | null;
  const accessToken = text(tokenBody?.access_token);
  if (!tokenResponse.response.ok || !accessToken) {
    throw new Error("Google Ads no pudo renovar el token de lectura.");
  }

  const reportResponse = await jsonFetch(
    googleAdsSearchUrl(normalizedCustomerId),
    {
      method: "POST",
      headers: googleAdsHeaders(accessToken, normalizedCustomerId),
      body: JSON.stringify({ query }),
    },
  );
  if (!reportResponse.response.ok) {
    throw new Error(googleAdsErrorMessage(reportResponse.response.status, reportResponse.body));
  }
  const batches = Array.isArray(reportResponse.body) ? reportResponse.body as Array<{ results?: AdsCampaignRow[] }> : [];
  return batches.flatMap((batch) => batch.results ?? []);
}

function summarize(items: AdsCampaignRow[]): GoogleAdsDashboardMetrics {
  const campaigns = new Map<string, GoogleAdsDashboardMetrics["campaigns"][number]>();
  let currency = "MXN";
  for (const item of items.filter(inUse)) {
    const id = item.campaign?.id;
    if (!id) continue;
    currency = item.customer?.currencyCode || currency;
    const current = campaigns.get(id) ?? {
      id,
      name: item.campaign?.name || "Campaña sin nombre",
      spend: 0,
      impressions: 0,
      clicks: 0,
      conversions: 0,
      conversionValue: 0,
    };
    current.spend += Math.round(Number(item.metrics?.costMicros ?? 0) / 10_000);
    current.impressions += Number(item.metrics?.impressions ?? 0);
    current.clicks += Number(item.metrics?.clicks ?? 0);
    current.conversions += Number(item.metrics?.conversions ?? 0);
    current.conversionValue += Math.round(Number(item.metrics?.conversionsValue ?? 0) * 100);
    campaigns.set(id, current);
  }

  const rows = [...campaigns.values()].sort((a, b) => b.spend - a.spend);
  const totals = rows.reduce((sum, campaign) => ({
    spend: sum.spend + campaign.spend,
    impressions: sum.impressions + campaign.impressions,
    clicks: sum.clicks + campaign.clicks,
    conversions: sum.conversions + campaign.conversions,
    conversionValue: sum.conversionValue + campaign.conversionValue,
  }), { spend: 0, impressions: 0, clicks: 0, conversions: 0, conversionValue: 0 });
  return {
    campaigns: rows,
    totals: {
      ...totals,
      ctr: totals.impressions ? totals.clicks / totals.impressions * 100 : null,
      cpc: totals.clicks ? totals.spend / totals.clicks : null,
      roas: totals.spend ? totals.conversionValue / totals.spend : null,
    },
    currency,
  };
}

type GoogleAdsAccess =
  | { status: "disconnected" | "configured"; message?: string }
  | { status: "ready"; account: string; read: (query: string) => Promise<AdsCampaignRow[]> };

/** Con qué cuenta se lee. La conectada con el botón manda; las claves pegadas a mano quedan de respaldo. */
export async function googleAdsAccess(organizationId: string): Promise<GoogleAdsAccess> {
  const link = await serviceLink(organizationId, "ads");
  if (link) {
    const account = link.resourceId;
    if (!account) return { status: "configured", message: "Elige qué cuenta de Google Ads ver, en Ajustes › Google." };
    return {
      status: "ready", account,
      read: async (query) => {
        const rows = await adsSearch<AdsCampaignRow>({ organizationId, connectionId: link.connectionId, service: "ads" }, account, query);
        await markSynced(organizationId, "ads");
        return rows;
      },
    };
  }
  const integration = await getIntegration(organizationId, "google_ads");
  if (!integration) return { status: "disconnected" };
  const credentials = integration.credentials as GoogleAdsCredentials;
  if (!text(credentials.refreshToken)) return { status: "configured", message: "Credenciales guardadas; falta Refresh Token para leer campañas." };
  return { status: "ready", account: text(credentials.customerId) ?? "", read: (query) => readWithKeys(credentials, query) };
}

/** Lee datos agregados de Google Ads con acceso de solo lectura y caché corta. */
export async function getGoogleAdsDashboard(
  organizationId: string,
  period: string,
): Promise<GoogleAdsDashboardResult> {
  const access = await googleAdsAccess(organizationId);
  if (access.status !== "ready") return { ...access, metrics: null };
  const key = `${organizationId}:${period}:${access.account}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.result;
  if (cache.size > 200) cache.clear();
  const { from, to } = dashboardRange(period);
  const query = campaignQuery(from.toISOString().slice(0, 10), to.toISOString().slice(0, 10));
  try {
    const rows = await access.read(query);
    const result: GoogleAdsDashboardResult = { status: "connected", metrics: summarize(rows) };
    cache.set(key, { result, expiresAt: Date.now() + CACHE_TTL_MS });
    // El nombre y el número de cada campaña quedan guardados: con ellos se reconoce la de un formulario o un clic.
    const { campaigns, currency } = result.metrics!;
    await saveAdTree(organizationId, "google_ads", campaigns.map((row) => ({ campaign: { id: row.id, name: row.name }, adSet: { id: null, name: null }, ad: { id: null, name: null } })))
      .then(() => linkTouches(organizationId))
      .catch((error: unknown) => console.warn("[google-ads] no se guardaron las campañas:", error instanceof Error ? error.message : error));
    await recordSync(organizationId, "google_ads", { records: campaigns.length, currency });
    return result;
  } catch (error) {
    const result: GoogleAdsDashboardResult = {
      status: "error",
      message: error instanceof Error ? error.message : "No se pudo leer Google Ads.",
      metrics: null,
    };
    cache.set(key, { result, expiresAt: Date.now() + 60_000 });
    await recordSync(organizationId, "google_ads", { error: result.message });
    return result;
  }
}

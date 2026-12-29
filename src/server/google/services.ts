import type { GoogleResource, GoogleService } from "@/lib/google-services";
import { isResultService } from "@/lib/google-services";
import { adsAccounts, adsSearch, campaignQuery, conversionActions, inUse, type AdsCampaignRow } from "./ads";
import { googleApi, type GoogleTarget } from "./api";
import { resultsReport } from "./conversions";
import { chooseResource, GoogleError, markSynced, serviceLink } from "./connections";

const MAX_PAGES = 10;

async function analyticsProperties(target: GoogleTarget): Promise<GoogleResource[]> {
  const found: GoogleResource[] = [];
  let page = "";
  for (let n = 0; n < MAX_PAGES; n++) {
    const data = await googleApi<{ accountSummaries?: { displayName?: string; propertySummaries?: { property?: string; displayName?: string }[] }[]; nextPageToken?: string }>(target, "admin", `/v1beta/accountSummaries?pageSize=200${page && `&pageToken=${encodeURIComponent(page)}`}`);
    for (const account of data.accountSummaries ?? []) for (const item of account.propertySummaries ?? []) {
      const id = item.property?.replace(/^properties\//, "");
      if (id) found.push({ id, name: item.displayName || id, group: account.displayName ?? null });
    }
    if (!(page = data.nextPageToken ?? "")) break;
  }
  return found;
}

async function searchSites(target: GoogleTarget): Promise<GoogleResource[]> {
  const data = await googleApi<{ siteEntry?: { siteUrl?: string; permissionLevel?: string }[] }>(target, "search", "/webmasters/v3/sites");
  return (data.siteEntry ?? []).filter((item) => item.siteUrl && item.permissionLevel !== "siteUnverifiedUser")
    .map((item) => ({ id: item.siteUrl!, name: item.siteUrl!.replace(/^sc-domain:/, "").replace(/\/$/, ""), group: item.siteUrl!.startsWith("sc-domain:") ? "Dominio completo" : "Dirección exacta" }));
}

async function targetFor(organizationId: string, service: GoogleService) {
  const link = await serviceLink(organizationId, service);
  if (!link) throw new GoogleError("needs_reauth");
  return { link, target: { organizationId, connectionId: link.connectionId, service, file: link.file } };
}
const DISCOVER = { analytics: analyticsProperties, "search-console": searchSites, ads: adsAccounts, "ads-ventas": conversionActions, "ads-calificados": conversionActions } as const;
const discover = (target: GoogleTarget) => DISCOVER[target.service](target);

/** Lo que esa cuenta puede ver de verdad, preguntado a Google en el momento. */
export async function listResources(organizationId: string, service: GoogleService): Promise<GoogleResource[]> {
  return discover((await targetFor(organizationId, service)).target);
}
/**
 * Con archivo JSON también vale el número de la propiedad: la lista pide una
 * función más de Google Cloud. Se comprueba leyendo una cifra de verdad.
 */
async function propertyByNumber(target: GoogleTarget, id: string): Promise<GoogleResource | null> {
  if (!/^\d{4,20}$/.test(id)) return null;
  const listed = await discover(target).catch(() => [] as GoogleResource[]);
  await googleApi(target, "data", `/v1beta/properties/${id}:runReport`, { dateRanges: [{ startDate: "7daysAgo", endDate: "today" }], metrics: [{ name: "sessions" }], limit: 1 });
  return listed.find((item) => item.id === id) ?? { id, name: `Propiedad ${id}`, group: null };
}
/** Un identificador escrito a mano no pasa: tiene que estar entre los que la cuenta puede ver. */
export async function selectResource(organizationId: string, service: GoogleService, id: string): Promise<GoogleResource | null> {
  const { target } = await targetFor(organizationId, service);
  const resource = target.file ? await propertyByNumber(target, id) : (await discover(target)).find((item) => item.id === id);
  if (resource) await chooseResource(organizationId, service, target.connectionId, resource);
  return resource ?? null;
}

const iso = (date: Date) => date.toISOString().slice(0, 10);
const DAY = 86_400_000;
/** `delay`: Search Console publica con unos dos días de atraso. */
function ranges(days: number, delay: number, now = Date.now()) {
  const end = now - delay * DAY;
  return { current: { startDate: iso(new Date(end - (days - 1) * DAY)), endDate: iso(new Date(end)) }, previous: { startDate: iso(new Date(end - (2 * days - 1) * DAY)), endDate: iso(new Date(end - days * DAY)) } };
}
export type GoogleReport = { from: string; to: string; totals: { label: string; value: number; before: number; kind: "number" | "percent" | "position" | "money" }[]; tables: { title: string; unit: string; rows: { name: string; value: number; extra?: string }[] }[] };

type RunReport = { rows?: { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }[] };
const num = (value: unknown) => { const parsed = Number(value ?? 0); return Number.isFinite(parsed) ? parsed : 0; };

async function analyticsReport(target: GoogleTarget, property: string, days: number): Promise<GoogleReport> {
  const { current, previous } = ranges(days, 0);
  const run = (body: object) => googleApi<RunReport>(target, "data", `/v1beta/properties/${encodeURIComponent(property)}:runReport`, body);
  const metrics = [["activeUsers", "Usuarios activos"], ["newUsers", "Usuarios nuevos"], ["sessions", "Sesiones"], ["engagedSessions", "Sesiones con interacción"], ["screenPageViews", "Vistas"], ["eventCount", "Eventos"], ["keyEvents", "Eventos clave"]] as const;
  const top = (dimension: string) => run({ dateRanges: [current], dimensions: [{ name: dimension }], metrics: [{ name: "sessions" }], orderBys: [{ metric: { metricName: "sessions" }, desc: true }], limit: 8 });
  const total = (range: object) => run({ dateRanges: [range], metrics: metrics.map(([name]) => ({ name })) });
  const [now, before, sources, campaigns, pages] = await Promise.all([total(current), total(previous), top("sessionSourceMedium"), top("sessionCampaignName"), top("landingPage")]);
  const rows = (report: RunReport) => (report.rows ?? []).map((row) => ({ name: row.dimensionValues?.[0]?.value || "(sin dato)", value: num(row.metricValues?.[0]?.value) }));
  return {
    from: current.startDate, to: current.endDate,
    totals: metrics.map(([, label], index) => ({ label, value: num(now.rows?.[0]?.metricValues?.[index]?.value), before: num(before.rows?.[0]?.metricValues?.[index]?.value), kind: "number" })),
    tables: [{ title: "De dónde llegan", unit: "sesiones", rows: rows(sources) }, { title: "Campañas", unit: "sesiones", rows: rows(campaigns) }, { title: "Página donde entran", unit: "sesiones", rows: rows(pages) }],
  };
}

type SearchRows = { rows?: { keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }[] };
const COUNTRIES: Record<string, string> = { mex: "México", usa: "Estados Unidos", can: "Canadá", esp: "España", col: "Colombia", arg: "Argentina" };
const DEVICES: Record<string, string> = { MOBILE: "Celular", DESKTOP: "Computadora", TABLET: "Tableta" };
async function searchReport(target: GoogleTarget, site: string, days: number): Promise<GoogleReport> {
  const { current, previous } = ranges(days, 2);
  const query = (range: object, dimensions: string[], rowLimit = 8) => googleApi<SearchRows>(target, "search", `/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, { ...range, dimensions, rowLimit });
  const [now, before, queries, pages, countries, devices] = await Promise.all([query(current, [], 1), query(previous, [], 1), query(current, ["query"]), query(current, ["page"]), query(current, ["country"]), query(current, ["device"])]);
  const [a, b] = [now.rows?.[0], before.rows?.[0]];
  const rows = (data: SearchRows, names: Record<string, string> = {}) => (data.rows ?? []).map((row) => ({ name: names[row.keys?.[0] ?? ""] ?? row.keys?.[0] ?? "(sin dato)", value: num(row.clicks), extra: `${num(row.impressions).toLocaleString("en-US")} veces en resultados` }));
  return {
    from: current.startDate, to: current.endDate,
    totals: [
      { label: "Clics", value: num(a?.clicks), before: num(b?.clicks), kind: "number" }, { label: "Veces que apareció", value: num(a?.impressions), before: num(b?.impressions), kind: "number" },
      { label: "Entran de cada 100", value: num(a?.ctr) * 100, before: num(b?.ctr) * 100, kind: "percent" }, { label: "Lugar promedio", value: num(a?.position), before: num(b?.position), kind: "position" },
    ],
    tables: [{ title: "Qué buscaron", unit: "clics", rows: rows(queries) }, { title: "Páginas", unit: "clics", rows: rows(pages) }, { title: "Países", unit: "clics", rows: rows(countries, COUNTRIES) }, { title: "Dispositivos", unit: "clics", rows: rows(devices, DEVICES) }],
  };
}

async function adsReport(target: GoogleTarget, account: string, days: number): Promise<GoogleReport> {
  const { current, previous } = ranges(days, 0);
  const [now, before] = await Promise.all([current, previous].map((range) => adsSearch<AdsCampaignRow>(target, account, campaignQuery(range.startDate, range.endDate))));
  const sum = (rows: AdsCampaignRow[], pick: (row: NonNullable<AdsCampaignRow["metrics"]>) => unknown) => rows.reduce((total, row) => total + num(pick(row.metrics ?? {})), 0);
  const cost = (rows: AdsCampaignRow[]) => sum(rows, (m) => m.costMicros) / 1_000_000;
  const currency = now![0]?.customer?.currencyCode ?? before![0]?.customer?.currencyCode;
  const counts = [["Veces que apareció", (m) => m.impressions], ["Clics", (m) => m.clicks], ["Conversiones", (m) => m.conversions]] as [string, (row: NonNullable<AdsCampaignRow["metrics"]>) => unknown][];
  const top = now!.filter(inUse).sort((a, b) => num(b.metrics?.costMicros) - num(a.metrics?.costMicros)).slice(0, 8);
  return {
    from: current.startDate, to: current.endDate,
    totals: [{ label: `Inversión${currency ? ` (${currency})` : ""}`, value: cost(now!), before: cost(before!), kind: "money" }, ...counts.map(([label, pick]) => ({ label, value: sum(now!, pick), before: sum(before!, pick), kind: "number" as const }))],
    tables: [{ title: "Campañas", unit: "clics", rows: top.map((row) => ({ name: row.campaign?.name || "Campaña sin nombre", value: num(row.metrics?.clicks), extra: `Inversión ${(num(row.metrics?.costMicros) / 1_000_000).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` })) }],
  };
}

const REPORT = { analytics: analyticsReport, "search-console": searchReport, ads: adsReport } as const;
export async function googleReport(organizationId: string, service: GoogleService, days: number): Promise<GoogleReport | null> {
  const { link, target } = await targetFor(organizationId, service);
  if (!link.resourceId) return null;
  // Estas cifras son de lo que mandó el CRM: están aquí, no en Google.
  if (isResultService(service)) return resultsReport(organizationId, service, days);
  const report = await REPORT[service](target, link.resourceId, days);
  await markSynced(organizationId, service);
  return report;
}

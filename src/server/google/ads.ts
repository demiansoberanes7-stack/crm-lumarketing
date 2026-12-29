import type { GoogleResource } from "@/lib/google-services";
import { GOOGLE_ADS_API_VERSION } from "@/server/ads/google-ads-api";
import { googleApi, type GoogleTarget } from "./api";

const MAX_ROOTS = 20;
const MAX_PAGES = 10;

/**
 * Cuenta elegida: «cuenta» o «administradora:cuenta» cuando se llega a ella por
 * una cuenta de administrador, que Google exige en cada consulta.
 */
const parts = (resourceId: string) => { const [a = "", b] = resourceId.split(":"); return { login: a, customer: b ?? a }; };

/** Consulta de solo lectura (GAQL), con todas sus páginas. */
export async function adsSearch<Row>(target: GoogleTarget, resourceId: string, query: string): Promise<Row[]> {
  const { login, customer } = parts(resourceId);
  const rows: Row[] = [];
  let pageToken = "";
  for (let n = 0; n < MAX_PAGES; n++) {
    const data = await googleApi<{ results?: Row[]; nextPageToken?: string }>(target, "ads", `/${GOOGLE_ADS_API_VERSION}/customers/${customer}/googleAds:search`, { query, ...(pageToken ? { pageToken } : {}) }, { "login-customer-id": login });
    rows.push(...(data.results ?? []));
    if (!(pageToken = data.nextPageToken ?? "")) return rows;
  }
  // Un total a medias se leería como el total.
  throw new Error("Google Ads devolvió demasiadas filas para sumarlas completas.");
}

type Client = { customerClient?: { id?: string; descriptiveName?: string; manager?: boolean; currencyCode?: string; testAccount?: boolean } };

/** Cuentas con anuncios que esa persona puede ver. Las de administrador solo agrupan: no tienen campañas propias. */
export async function adsAccounts(target: GoogleTarget): Promise<GoogleResource[]> {
  const { resourceNames = [] } = await googleApi<{ resourceNames?: string[] }>(target, "ads", `/${GOOGLE_ADS_API_VERSION}/customers:listAccessibleCustomers`);
  const roots = resourceNames.map((name) => name.replace(/^customers\//, "")).filter((id) => /^\d+$/.test(id)).slice(0, MAX_ROOTS);
  const answers = await Promise.allSettled(roots.map(async (root) => ({ root, clients: await adsSearch<Client>(target, root, "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.currency_code, customer_client.test_account FROM customer_client WHERE customer_client.status = 'ENABLED'") })));
  // Una cuenta cancelada no esconde a las demás; si ninguna contestó, se dice por qué.
  const failed = answers.find((item) => item.status === "rejected");
  if (failed && answers.every((item) => item.status === "rejected")) throw failed.reason;
  const found = new Map<string, GoogleResource>();
  for (const answer of answers) {
    if (answer.status !== "fulfilled") continue;
    const { root, clients } = answer.value;
    const owner = clients.find((row) => row.customerClient?.id === root)?.customerClient;
    for (const { customerClient: item } of clients) {
      if (!item?.id || item.manager) continue;
      const direct = item.id === root;
      if (found.has(item.id) && !direct) continue;
      const name = item.descriptiveName || `Cuenta ${item.id}`;
      found.set(item.id, { id: direct ? item.id : `${root}:${item.id}`, name: `${name}${item.currencyCode ? ` (${item.currencyCode})` : ""}${item.testAccount ? ", de prueba" : ""}`, group: direct ? null : owner?.descriptiveName || `Administradora ${root}` });
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export type AdsCampaignRow = {
  campaign?: { id?: string; name?: string; status?: string };
  customer?: { currencyCode?: string };
  segments?: { date?: string };
  metrics?: { impressions?: string; clicks?: string; costMicros?: string; conversions?: number; conversionsValue?: number };
};
/** Una campaña quitada cuenta si gastó en el periodo; sin cifras, solo estorba. */
export const inUse = (row: AdsCampaignRow) => row.campaign?.status !== "REMOVED" || Number(row.metrics?.costMicros ?? 0) > 0 || Number(row.metrics?.impressions ?? 0) > 0;
/** Campañas con sus cifras del periodo. */
export const campaignQuery = (startDate: string, endDate: string) =>
  `SELECT campaign.id, campaign.name, campaign.status, customer.currency_code, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM campaign WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'`;
/** Lo mismo, separado por día de la cuenta. Google omite los días sin actividad. */
export const dailyCampaignQuery = (startDate: string, endDate: string) =>
  campaignQuery(startDate, endDate).replace("SELECT ", "SELECT segments.date, ");

type ActionRow = { conversionAction?: { id?: string; name?: string } };
/** Conversiones a las que se les puede avisar desde fuera: en Google Ads son las de «importar desde clics». */
export async function conversionActions(target: GoogleTarget): Promise<GoogleResource[]> {
  const accounts = await adsAccounts(target);
  const found = await Promise.all(accounts.map(async (account) =>
    (await adsSearch<ActionRow>(target, account.id, "SELECT conversion_action.id, conversion_action.name FROM conversion_action WHERE conversion_action.status = 'ENABLED' AND conversion_action.type = 'UPLOAD_CLICKS'"))
      .flatMap(({ conversionAction: item }) => (item?.id ? [{ id: `${account.id}/${item.id}`, name: item.name || `Conversión ${item.id}`, group: account.name }] : []))));
  return found.flat();
}
/** «administradora:cuenta/conversión», como se guarda al elegirla. */
export function conversionDestination(resourceId: string) {
  const [account = "", action = ""] = resourceId.split("/");
  const { login, customer } = parts(account);
  const ads = (accountId: string) => ({ accountType: "GOOGLE_ADS", accountId });
  return { operatingAccount: ads(customer), loginAccount: ads(login), productDestinationId: action };
}

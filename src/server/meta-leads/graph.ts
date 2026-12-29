import { graphRequest, MetaApiError } from "@/lib/meta/client";
import type { MetaAnswer } from "@/lib/meta-form-lead";

/** Lectura de los formularios instantáneos (Lead Ads) por la Graph API. */

type Paged<T> = { data?: T[]; paging?: { next?: string; cursors?: { after?: string } } };

export type MetaOption = { id: string; name: string };
export type MetaForm = { id: string; name: string | null; leadsCount: number | null };
export type MetaLead = {
  id: string;
  submittedAt: Date;
  campaignId: string | null;
  campaignName: string | null;
  adSetId: string | null;
  adSetName: string | null;
  adId: string | null;
  adName: string | null;
  platform: string | null;
  answers: MetaAnswer[];
};

const PAGE_SIZE = 100;
/** 5 000 envíos por formulario y vuelta; lo que falte entra en la siguiente. */
const MAX_PAGES = 50;

/** Usa el cursor y no `paging.next`, que puede traer el token en la dirección. */
async function readPages<T>(
  path: string,
  params: Record<string, string>,
  token: string,
  onPage: (rows: T[]) => Promise<void> | void
): Promise<void> {
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ limit: String(PAGE_SIZE), ...params, ...(after ? { after } : {}) });
    const body = await graphRequest<Paged<T>>(`${path}?${query}`, { token });
    await onPage(body?.data ?? []);
    after = body?.paging?.cursors?.after;
    if (!body?.paging?.next || !after) return;
  }
}

/** Meta rechaza la consulta entera por un campo que no reconoce o no autoriza. */
function rejectedFields(error: unknown): boolean {
  return error instanceof MetaApiError && [10, 100, 200].includes(error.code ?? 0);
}

export async function listPages(token: string): Promise<MetaOption[]> {
  const pages: MetaOption[] = [];
  await readPages<{ id: string; name?: string }>("me/accounts", { fields: "id,name" }, token, (rows) => {
    pages.push(...rows.map((row) => ({ id: row.id, name: row.name ?? row.id })));
  });
  return pages;
}

/** Conjuntos de datos (antes píxeles) de la cuenta publicitaria. */
export async function listDatasets(token: string, adAccountId: string): Promise<MetaOption[]> {
  const datasets: MetaOption[] = [];
  await readPages<{ id: string; name?: string }>(`${adAccountId}/adspixels`, { fields: "id,name" }, token, (rows) => {
    datasets.push(...rows.map((row) => ({ id: row.id, name: row.name ?? row.id })));
  });
  return datasets;
}

/** Los formularios y sus envíos se leen con el token de la página, no con el del usuario. */
export async function readPageToken(token: string, pageId: string): Promise<string> {
  const page = await graphRequest<{ access_token?: string }>(`${pageId}?fields=access_token`, { token });
  if (!page?.access_token) {
    throw new MetaApiError("El token no administra esa página de Facebook", { status: 403, code: 200 });
  }
  return page.access_token;
}

export async function listForms(pageToken: string, pageId: string): Promise<MetaForm[]> {
  const read = async (fields: string) => {
    const forms: MetaForm[] = [];
    await readPages<{ id: string; name?: string; leads_count?: number }>(
      `${pageId}/leadgen_forms`, { fields }, pageToken,
      (rows) => { forms.push(...rows.map((row) => ({ id: row.id, name: row.name ?? null, leadsCount: row.leads_count ?? null }))); }
    );
    return forms;
  };
  try {
    return await read("id,name,leads_count");
  } catch (error) {
    // `leads_count` solo ahorra consultas: sin él se lee cada formulario.
    if (!rejectedFields(error)) throw error;
    return read("id,name");
  }
}

type RawLead = {
  id: string;
  created_time: string;
  campaign_id?: string;
  campaign_name?: string;
  adset_id?: string;
  adset_name?: string;
  ad_id?: string;
  ad_name?: string;
  platform?: string;
  field_data?: { name?: string; values?: unknown[] }[];
};

function toLead(row: RawLead): MetaLead {
  return {
    id: row.id,
    submittedAt: new Date(row.created_time),
    campaignId: row.campaign_id ?? null,
    campaignName: row.campaign_name ?? null,
    adSetId: row.adset_id ?? null,
    adSetName: row.adset_name ?? null,
    adId: row.ad_id ?? null,
    adName: row.ad_name ?? null,
    platform: row.platform ?? null,
    answers: (row.field_data ?? []).map((field) => ({
      name: field.name ?? "",
      values: (field.values ?? []).map(String),
    })),
  };
}

const LEAD_FIELDS = "id,created_time,field_data";

/** Envíos posteriores a `since`, página por página para no perder lo ya leído. */
export async function readFormLeads(
  pageToken: string,
  formId: string,
  since: Date,
  onPage: (leads: MetaLead[]) => Promise<void>
): Promise<void> {
  const read = (fields: string) => readPages<RawLead>(`${formId}/leads`, {
    fields,
    filtering: JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: Math.floor(since.getTime() / 1000) }]),
  }, pageToken, (rows) => onPage(rows.map(toLead)));
  try {
    await read(`${LEAD_FIELDS},campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,platform`);
  } catch (error) {
    // Sin permiso sobre los anuncios se pierde la campaña, no el prospecto.
    if (!rejectedFields(error)) throw error;
    await read(LEAD_FIELDS);
  }
}

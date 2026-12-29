import { graphRequest, MetaApiError } from "@/lib/meta/client";
import { linkTouches, saveAdTree, unknownAds, type AdBranch } from "@/server/attribution/ad-tree";
import { normalizeAccountId, type MetaCredentials } from "@/server/ads/meta-insights";
import { describeSyncError } from "@/server/ads/sync-status";
import { recordSync, syncIsOlderThan } from "@/server/sync-state";

type Named = { id?: string; name?: string; status?: string; objective?: string };
type RawAd = Named & { adset?: Named; campaign?: Named };
const FIELDS = "id,name,status,adset{id,name,status},campaign{id,name,objective,status}";
const PAGE = 200;
const MAX_PAGES = 25;
/** Los anuncios cambian poco: la lista completa se lee cada seis horas. */
const EVERY_MS = 6 * 3_600_000;

const node = (value: Named | undefined) => ({ id: value?.id ?? null, name: value?.name ?? null, status: value?.status ?? null, objective: value?.objective ?? null });
export const toBranch = (ad: RawAd): AdBranch => ({ campaign: node(ad.campaign), adSet: node(ad.adset), ad: node(ad) });

/**
 * Lee campaña, conjunto y anuncio de la cuenta para saber de qué campaña es
 * cada clic. Un anuncio archivado no sale en la lista: se pregunta por él.
 */
export async function syncMetaAdTree(organizationId: string, credentials: MetaCredentials): Promise<void> {
  const { accessToken: token, adAccountId } = credentials;
  if (!token || !adAccountId) return;
  try {
    const stale = await syncIsOlderThan(organizationId, "meta_ads_tree", EVERY_MS);
    let saved = 0;
    if (stale) {
      let after: string | undefined;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const query = new URLSearchParams({ fields: FIELDS, limit: String(PAGE), ...(after ? { after } : {}) });
        const body = await graphRequest<{ data?: RawAd[]; paging?: { next?: string; cursors?: { after?: string } } }>(`${normalizeAccountId(adAccountId)}/ads?${query}`, { token });
        saved += await saveAdTree(organizationId, "meta_ads", (body?.data ?? []).map(toBranch));
        after = body?.paging?.cursors?.after;
        if (!body?.paging?.next || !after) break;
      }
      await linkTouches(organizationId);
    }
    const missing = await unknownAds(organizationId);
    for (const id of missing) {
      if (!/^\d{5,64}$/.test(id)) continue;
      try {
        const ad = await graphRequest<RawAd>(`${id}?fields=${encodeURIComponent(FIELDS)}`, { token });
        if (ad?.campaign?.id) saved += await saveAdTree(organizationId, "meta_ads", [toBranch({ ...ad, id })]);
      } catch (error) {
        // Borrado, o de otra cuenta: se queda sin campaña conocida, no se supone una.
        if (!(error instanceof MetaApiError) || error.isAuthError || error.status === 0 || error.status >= 500) throw error;
      }
    }
    if (missing.length) await linkTouches(organizationId);
    if (stale) await recordSync(organizationId, "meta_ads_tree", { records: saved });
  } catch (error) {
    const detail = describeSyncError(error instanceof Error ? error.message : String(error), token);
    await recordSync(organizationId, "meta_ads_tree", { error: detail });
    console.warn(`[ads] anuncios de ${organizationId}: ${detail}`);
  }
}

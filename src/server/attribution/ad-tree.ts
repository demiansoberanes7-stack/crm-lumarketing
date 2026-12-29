import { sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";

/**
 * Campaña → conjunto → anuncio, con los números de la plataforma. Los guardan
 * la lectura de la cuenta publicitaria y los formularios; con ellos se completa
 * de qué campaña es un clic que solo trajo el número del anuncio.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
type Node = { id: string | null; name: string | null; status?: string | null; objective?: string | null };
export type AdBranch = { campaign: Node; adSet: Node; ad: Node };

const short = (value: string | null | undefined, max = 255) => value?.trim().slice(0, max) || null;

/** Sin nombre todavía se guarda el número; un nombre real nunca se cambia por el número. */
export async function saveAdTree(organizationId: string, platform: "meta_ads" | "google_ads", branches: AdBranch[], db: Db = getDb()): Promise<number> {
  const campaigns = new Map<string, string>();
  const adSets = new Map<string, string>();
  let ads = 0;
  for (const { campaign, adSet, ad } of branches) {
    if (!campaign.id) continue;
    let campaignId = campaigns.get(campaign.id);
    if (!campaignId) {
      const C = schema.campaign;
      const [row] = await db.insert(C).values({
        id: newId("campaign"), organizationId, platform, externalId: campaign.id, name: short(campaign.name) ?? campaign.id,
        objective: short(campaign.objective, 100), status: short(campaign.status, 30)?.toLowerCase() ?? "active",
      }).onConflictDoUpdate({
        target: [C.organizationId, C.platform, C.externalId], targetWhere: sql`external_id IS NOT NULL`,
        set: {
          name: short(campaign.name) ?? sql`${C.name}`, objective: short(campaign.objective, 100) ?? sql`${C.objective}`,
          status: short(campaign.status, 30)?.toLowerCase() ?? sql`${C.status}`, updatedAt: new Date(),
        },
      }).returning({ id: C.id });
      if (!row) continue;
      campaignId = row.id as string;
      campaigns.set(campaign.id, campaignId);
    }
    let adSetId = adSet.id ? adSets.get(adSet.id) ?? null : null;
    if (adSet.id && !adSetId) {
      const S = schema.adSet;
      const [row] = await db.insert(S).values({ id: newId("adSet"), organizationId, campaignId, externalId: adSet.id, name: short(adSet.name) ?? adSet.id, status: short(adSet.status, 30)?.toLowerCase() ?? "active" })
        .onConflictDoUpdate({ target: [S.campaignId, S.externalId], targetWhere: sql`external_id IS NOT NULL`, set: { name: short(adSet.name) ?? sql`${S.name}`, status: short(adSet.status, 30)?.toLowerCase() ?? sql`${S.status}` } })
        .returning({ id: S.id });
      adSetId = (row?.id as string | undefined) ?? null;
      if (adSetId) adSets.set(adSet.id, adSetId);
    }
    if (!ad.id) continue;
    const A = schema.adCreative;
    await db.insert(A).values({ id: newId("adCreative"), organizationId, campaignId, adSetId, externalId: ad.id, name: short(ad.name) ?? ad.id, status: short(ad.status, 30)?.toLowerCase() ?? null })
      .onConflictDoUpdate({
        target: [A.organizationId, A.externalId], targetWhere: sql`external_id IS NOT NULL`,
        set: { name: short(ad.name) ?? sql`${A.name}`, campaignId, ...(adSetId ? { adSetId } : {}), status: short(ad.status, 30)?.toLowerCase() ?? sql`${A.status}`, updatedAt: new Date() },
      });
    ads += 1;
  }
  return ads;
}

/** Une los toques con el anuncio y la campaña que el CRM ya conoce. Solo llena lo vacío. */
export async function linkTouches(organizationId: string, db: Db = getDb()): Promise<void> {
  await db.execute(sql`
    update attribution_event a set
      creative_id = cr.id, campaign_id = c.id, campaign_external_id = c.external_id,
      ad_set_external_id = coalesce(a.ad_set_external_id, s.external_id),
      ad_name = coalesce(a.ad_name, cr.name), campaign_name = coalesce(a.campaign_name, c.name)
    from ad_creative cr
      join campaign c on c.id = cr.campaign_id and c.organization_id = ${organizationId} and c.external_id is not null
      left join ad_set s on s.id = cr.ad_set_id and s.organization_id = ${organizationId}
    where a.organization_id = ${organizationId} and cr.organization_id = ${organizationId}
      and a.ad_external_id = cr.external_id and a.platform = c.platform and (a.creative_id is null or a.campaign_id is null)
      and (a.campaign_external_id is null or a.campaign_external_id = c.external_id)`);
  await db.execute(sql`
    update attribution_event a set campaign_id = c.id, campaign_name = coalesce(a.campaign_name, c.name)
    from campaign c
    where a.organization_id = ${organizationId} and c.organization_id = ${organizationId}
      and a.campaign_id is null and a.campaign_external_id = c.external_id and a.platform = c.platform`);
}

/** Anuncios que trajeron gente y cuya campaña todavía no se conoce. */
export async function unknownAds(organizationId: string, limit = 20): Promise<string[]> {
  const rows = await getDb().execute<{ id: string }>(sql`
    select a.ad_external_id as id from attribution_event a
    where a.organization_id = ${organizationId} and a.platform = 'meta_ads' and a.ad_external_id is not null and a.campaign_external_id is null
    group by 1 order by max(a.occurred_at) desc limit ${limit}`);
  return [...rows].map((row) => row.id);
}

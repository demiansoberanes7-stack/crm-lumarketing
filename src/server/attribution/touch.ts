/**
 * 016 — Productores de `attribution_event` (first/last touch).
 *
 * La tabla ya existía y ya la leían el dashboard y el reporte comercial
 * (`dashboard/query.ts`, `commercial/query.ts:224-235`), pero NADIE la
 * escribía: todos esos KPIs daban cero. Este módulo es el productor único.
 *
 * Tres hechos, tres vocabularios, sin inventar origen donde no lo hay:
 *  - `anuncio`      — llegó un referral de Meta (ctwa_clid). Lo más rico.
 *  - `declarado`    — el dueño dio de alta el contacto con fuente/medio.
 *  - `canal`        — solo se sabe por qué canal entró (WhatsApp, IG…).
 *
 * Idempotencia: el primer toque está protegido por el índice único PARCIAL
 * `attribution_event_first_uq` (org + contacto donde touch_type='first'),
 * así que dos webhooks simultáneos no pueden anotar dos primeros toques.
 * Los demás toques llevan `dedupe_key` (mensaje, formulario o solicitud): el
 * reintento del mismo webhook no suma otro.
 *
 * Los números de campaña, conjunto y anuncio son los que entrega la plataforma.
 * Lo que falta se deja vacío; `linkTouches` lo completa si el CRM ya leyó ese
 * anuncio de la cuenta publicitaria.
 */
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { linkTouches, saveAdTree } from "@/server/attribution/ad-tree";
import { ACQUISITION_CHANNELS } from "@/lib/acquisition-channel";
import type { WebTracking } from "@/lib/web-tracking";
import { hasUtm, parseClickId, parseUtmParams, type UtmParams } from "@/lib/utm";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type TouchType = "first" | "last";

export type AttributionKind = "anuncio" | "declarado" | "canal";

/** Canal del catálogo al que equivale cada canal de contacto de la bandeja. */
const CHANNEL_BY_CONTACT_CHANNEL: Record<string, string> = {
  whatsapp: "whatsapp_directo",
  instagram: "instagram_organico",
  messenger: "facebook_organico",
  facebook: "facebook_organico",
  tiktok: "tiktok_organico",
};

/** Lo que dijo la plataforma sobre el anuncio. */
export type PlatformFacts = {
  platform: "meta_ads" | "google_ads";
  campaignExternalId?: string | null;
  adSetExternalId?: string | null;
  adExternalId?: string | null;
  adName?: string | null;
  formExternalId?: string | null;
  leadExternalId?: string | null;
};

type InsertTouchInput = {
  organizationId: string;
  contactId: string;
  conversationId?: string | null;
  touchType: TouchType;
  attributionKind: AttributionKind;
  channelId?: string | null;
  clickId?: string | null;
  clickIdType?: string | null;
  source?: string | null;
  medium?: string | null;
  campaignName?: string | null;
  utms?: UtmParams;
  facts?: PlatformFacts | null;
  landingPath?: string | null;
  dedupeKey?: string | null;
  occurredAt?: Date;
};

const cut = (value: string | null | undefined, max: number) => value?.slice(0, max) || null;

const factColumns = (facts: PlatformFacts | null | undefined) => ({
  platform: facts?.platform ?? null,
  campaignExternalId: cut(facts?.campaignExternalId, 64),
  adSetExternalId: cut(facts?.adSetExternalId, 64),
  adExternalId: cut(facts?.adExternalId, 64),
  adName: cut(facts?.adName, 255),
  formExternalId: cut(facts?.formExternalId, 64),
  leadExternalId: cut(facts?.leadExternalId, 255),
});

/** Inserta el toque. `false` = ya existía el primero (índice parcial). */
async function insertTouch(db: Db, input: InsertTouchInput): Promise<boolean> {
  const utm = input.utms ?? null;
  const rows = await db
    .insert(schema.attributionEvent)
    .values({
      id: newId("attributionEvent"),
      organizationId: input.organizationId,
      contactId: input.contactId,
      conversationId: input.conversationId ?? null,
      channelId: input.channelId ?? null,
      touchType: input.touchType,
      attributionType: input.attributionKind,
      source: input.source ?? null,
      medium: input.medium ?? null,
      campaignName: input.campaignName ?? null,
      utmSource: utm?.utmSource ?? null,
      utmMedium: utm?.utmMedium ?? null,
      utmCampaign: utm?.utmCampaign ?? null,
      utmContent: utm?.utmContent ?? null,
      utmTerm: utm?.utmTerm ?? null,
      clickId: input.clickId ?? null,
      clickIdType: input.clickId ? input.clickIdType ?? null : null,
      ...factColumns(input.facts),
      landingPath: cut(input.landingPath, 512),
      dedupeKey: cut(input.dedupeKey, 255),
      occurredAt: input.occurredAt ?? new Date(),
    })
    .onConflictDoNothing()
    .returning({ id: schema.attributionEvent.id });
  return Boolean(rows[0]);
}

/** Resuelve el canal del catálogo por su `key` (el catálogo va por nombre). */
async function resolveChannelByKey(
  db: Db,
  organizationId: string,
  key: string
): Promise<string | null> {
  const seed = ACQUISITION_CHANNELS.find((c) => c.key === key);
  if (!seed) return null;
  const [row] = await db
    .select({ id: schema.acquisitionChannel.id })
    .from(schema.acquisitionChannel)
    .where(
      and(
        eq(schema.acquisitionChannel.organizationId, organizationId),
        eq(schema.acquisitionChannel.name, seed.name)
      )
    )
    .limit(1);
  return row?.id ?? null;
}

/**
 * Rellena `contact.acquisitionChannelId` solo si estaba vacío: el primer canal
 * que se prueba es el que queda. Si ya el dueño lo asignó, no se pisa.
 */
async function claimContactChannel(
  db: Db,
  organizationId: string,
  contactId: string,
  channelId: string
): Promise<boolean> {
  const [contact] = await db
    .select({ acquisitionChannelId: schema.contact.acquisitionChannelId })
    .from(schema.contact)
    .where(and(eq(schema.contact.id, contactId), eq(schema.contact.organizationId, organizationId)))
    .limit(1);
  if (!contact || contact.acquisitionChannelId) return false;
  await db
    .update(schema.contact)
    .set({ acquisitionChannelId: channelId, updatedAt: new Date() })
    .where(eq(schema.contact.id, contactId));
  return true;
}

type Referral = {
  ctwa_clid?: string;
  source_id?: string;
  source_type?: string;
  source_url?: string;
  headline?: string;
};

function referralFacts(referral: Referral) {
  const utms = parseUtmParams(referral.source_url);
  const click = referral.ctwa_clid ? { clickId: referral.ctwa_clid, clickIdType: "ctwa_clid" } : parseClickId(referral.source_url);
  // Una publicación también trae número, pero no es el de un anuncio.
  const isPost = referral.source_type === "post";
  return {
    clickId: click?.clickId ?? null,
    clickIdType: click?.clickIdType ?? null,
    // El titular es del anuncio, no de la campaña: guardarlo como campaña mezclaba dos cosas.
    campaignName: null,
    platform: { platform: "meta_ads", adExternalId: isPost ? null : referral.source_id ?? null, adName: referral.headline ?? null } satisfies PlatformFacts as PlatformFacts,
    // Los UTM del anuncio mandan sobre el adivinado: si no, el clic de Meta.
    source: (hasUtm(utms) ? utms.utmSource : null) ?? "whatsapp",
    medium: (hasUtm(utms) ? utms.utmMedium : null) ?? "clic",
    utms,
  };
}

/**
 * Primer toque: se registra al nacer la oportunidad del contacto, en el único
 * embudo por el que pasa TODO lead (webhook, alta manual e import).
 *
 * No revienta nunca: la atribución es best-effort igual que los webhooks.
 */
export async function recordLeadFirstTouch(input: {
  db?: Db;
  organizationId: string;
  contactId: string;
  conversationId?: string | null;
  referral?: Referral | null;
  occurredAt?: Date;
}): Promise<boolean> {
  try {
    const db = input.db ?? getDb();

    const [contact] = await db
      .select({
        channel: schema.contact.channel,
        source: schema.contact.source,
        medium: schema.contact.medium,
        acquisitionChannelId: schema.contact.acquisitionChannelId,
      })
      .from(schema.contact)
      .where(and(eq(schema.contact.id, input.contactId), eq(schema.contact.organizationId, input.organizationId)))
      .limit(1);
    if (!contact) return false;

    // El referral llega con el mensaje en la bandeja, no con el alta del lead:
    // si aquí no vino, se busca el que Meta dejó registrado para este contacto
    // (`ad_attribution`) para no perder el clic de la primera vez.
    let referral = input.referral ?? null;
    if (!referral) {
      const [ad] = await db
        .select({
          ctwaClid: schema.adAttribution.ctwaClid,
          sourceId: schema.adAttribution.sourceId,
          sourceType: schema.adAttribution.sourceType,
          sourceUrl: schema.adAttribution.sourceUrl,
          headline: schema.adAttribution.headline,
        })
        .from(schema.adAttribution)
        .where(and(eq(schema.adAttribution.organizationId, input.organizationId), eq(schema.adAttribution.contactId, input.contactId)))
        .limit(1);
      if (ad && (ad.ctwaClid || ad.sourceId || ad.sourceUrl)) {
        referral = {
          ctwa_clid: ad.ctwaClid ?? undefined,
          source_id: ad.sourceId ?? undefined,
          source_type: ad.sourceType ?? undefined,
          source_url: ad.sourceUrl ?? undefined,
          headline: ad.headline ?? undefined,
        };
      }
    }

    let channelId: string | null = contact.acquisitionChannelId;
    let facts: {
      clickId: string | null;
      clickIdType?: string | null;
      platform?: PlatformFacts;
      campaignName: string | null;
      source: string | null;
      medium: string | null;
      utms: UtmParams;
    };

    if (referral?.ctwa_clid || referral?.source_id) {
      facts = referralFacts(referral);
      const metaAds = await resolveChannelByKey(db, input.organizationId, "meta_ads");
      if (metaAds && !channelId) {
        channelId = metaAds;
        await claimContactChannel(db, input.organizationId, input.contactId, metaAds);
      }
    } else if (contact.source || contact.medium) {
      facts = {
        clickId: null,
        campaignName: null,
        source: contact.source,
        medium: contact.medium,
        utms: parseUtmParams(null),
      };
    } else {
      const key = CHANNEL_BY_CONTACT_CHANNEL[contact.channel] ?? "desconocido";
      facts = {
        clickId: null,
        campaignName: null,
        source: key,
        medium: "canal",
        utms: parseUtmParams(null),
      };
      if (!channelId) {
        const resolved = await resolveChannelByKey(db, input.organizationId, key);
        if (resolved) {
          channelId = resolved;
          await claimContactChannel(db, input.organizationId, input.contactId, resolved);
        }
      }
    }

    const kind: AttributionKind = referral?.ctwa_clid || referral?.source_id
      ? "anuncio"
      : contact.source || contact.medium
        ? "declarado"
        : "canal";

    const inserted = await insertTouch(db, {
      organizationId: input.organizationId,
      contactId: input.contactId,
      conversationId: input.conversationId ?? null,
      touchType: "first",
      attributionKind: kind,
      channelId,
      clickId: facts.clickId,
      clickIdType: facts.clickIdType,
      facts: facts.platform,
      source: facts.source,
      medium: facts.medium,
      campaignName: facts.campaignName,
      utms: facts.utms,
      occurredAt: input.occurredAt,
    });
    if (inserted && facts.platform?.adExternalId) await linkTouches(input.organizationId, db);
    return inserted;
  } catch (err) {
    console.error("[attribution] No se pudo registrar el primer toque:", err);
    return false;
  }
}

/**
 * Último toque desde un anuncio de Meta (llega con el mensaje en la bandeja).
 * Puede llevar UTMs si la URL del anuncio las trae.
 */
export async function recordReferralTouch(input: {
  organizationId: string;
  contactId: string;
  conversationId?: string | null;
  referral: Referral;
  /** El mensaje que lo trajo: el reintento del webhook repite el mismo. */
  dedupeKey?: string | null;
  occurredAt?: Date;
}): Promise<void> {
  try {
    const db = getDb();
    const facts = referralFacts(input.referral);
    const metaAds = await resolveChannelByKey(db, input.organizationId, "meta_ads");
    if (metaAds) await claimContactChannel(db, input.organizationId, input.contactId, metaAds);

    await insertTouch(db, {
      organizationId: input.organizationId,
      contactId: input.contactId,
      conversationId: input.conversationId ?? null,
      touchType: "last",
      attributionKind: input.referral.ctwa_clid || input.referral.source_id ? "anuncio" : "declarado",
      channelId: metaAds,
      clickId: facts.clickId,
      clickIdType: facts.clickIdType,
      facts: facts.platform,
      dedupeKey: input.dedupeKey,
      source: facts.source,
      medium: facts.medium,
      campaignName: facts.campaignName,
      utms: facts.utms,
      occurredAt: input.occurredAt,
    });
    if (facts.platform.adExternalId) await linkTouches(input.organizationId, db);
  } catch (err) {
    console.error("[attribution] No se pudo registrar el toque del anuncio:", err);
  }
}

/** Llenó un formulario de una campaña de Meta o Google: el canal y la campaña quedan en los reportes. */
export async function recordFormTouch(input: {
  organizationId: string;
  contactId: string;
  source: string;
  channel: "meta_ads" | "google_ads";
  campaignName: string | null;
  facts?: Omit<PlatformFacts, "platform"> & { adSetName?: string | null; clickId?: string | null };
  /** El contacto nació con este formulario: su primer toque es este anuncio. */
  isNew?: boolean;
  occurredAt: Date;
}): Promise<void> {
  try {
    const db = getDb();
    const { organizationId, contactId } = input;
    const ads = await resolveChannelByKey(db, organizationId, input.channel);
    if (ads) await claimContactChannel(db, organizationId, contactId, ads);
    const facts: PlatformFacts = { ...input.facts, platform: input.channel };
    const click = input.facts?.clickId ? { clickId: input.facts.clickId.slice(0, 255), clickIdType: "gclid" } : {};
    await insertTouch(db, {
      organizationId,
      contactId,
      touchType: "last",
      attributionKind: "anuncio",
      channelId: ads,
      source: input.source,
      medium: "formulario",
      campaignName: input.campaignName,
      facts,
      ...click,
      dedupeKey: facts.leadExternalId ? `${input.channel}:${facts.leadExternalId}` : null,
      occurredAt: input.occurredAt,
    });
    if (input.isNew) {
      const A = schema.attributionEvent;
      await db.update(A)
        .set({ ...factColumns(facts), ...click, attributionType: "anuncio", source: input.source, medium: "formulario", campaignName: input.campaignName, occurredAt: input.occurredAt, ...(ads ? { channelId: ads } : {}) })
        .where(and(eq(A.organizationId, organizationId), eq(A.contactId, contactId), eq(A.touchType, "first")));
    }
    await saveAdTree(organizationId, input.channel, [{
      campaign: { id: facts.campaignExternalId ?? null, name: input.campaignName },
      adSet: { id: facts.adSetExternalId ?? null, name: input.facts?.adSetName ?? null },
      ad: { id: facts.adExternalId ?? null, name: facts.adName ?? null },
    }], db);
    await linkTouches(organizationId, db);
  } catch (err) {
    console.error("[attribution] No se pudo registrar el toque del formulario:", err);
  }
}

/** Último toque cuando el dueño da de alta un contacto con fuente/medio. */
export async function recordDeclaredTouch(input: {
  organizationId: string;
  contactId: string;
  source?: string | null;
  medium?: string | null;
  channelId?: string | null;
  campaignName?: string | null;
  utms?: UtmParams;
  clickId?: string | null;
  clickIdType?: string | null;
  landingPath?: string | null;
  dedupeKey?: string | null;
  /** El contacto nació con esta solicitud: su primer toque lleva los mismos datos. */
  isNew?: boolean;
  occurredAt?: Date;
}): Promise<void> {
  if (!input.source && !input.medium) return;
  try {
    const db = getDb();
    const web = { utms: input.utms, clickId: input.clickId, clickIdType: input.clickIdType, landingPath: input.landingPath };
    await insertTouch(db, {
      ...web,
      dedupeKey: input.dedupeKey,
      organizationId: input.organizationId,
      contactId: input.contactId,
      touchType: "last",
      attributionKind: "declarado",
      channelId: input.channelId ?? null,
      source: input.source ?? null,
      medium: input.medium ?? null,
      campaignName: input.campaignName ?? null,
      occurredAt: input.occurredAt,
    });
    if (input.isNew) {
      const A = schema.attributionEvent;
      await db.update(A)
        .set({ ...input.utms, clickId: input.clickId ?? null, clickIdType: input.clickId ? input.clickIdType ?? null : null, landingPath: cut(input.landingPath, 512), source: input.source ?? null, medium: input.medium ?? null, campaignName: input.campaignName ?? null })
        .where(and(eq(A.organizationId, input.organizationId), eq(A.contactId, input.contactId), eq(A.touchType, "first")));
    }
  } catch (err) {
    console.error("[attribution] No se pudo registrar el toque declarado:", err);
  }
}

/**
 * Formulario de un sitio propio (WordPress o Monitoreo web). Solo anota algo si
 * la visita traía campaña: sin ella, el contacto conserva «sitio web» como
 * origen y no se supone nada. A quien ya existía se le suma la llegada; su
 * primer origen no cambia.
 */
export async function recordWebTouch(input: { organizationId: string; contactId: string; isNew: boolean; tracking: WebTracking; dedupeKey: string | null }): Promise<void> {
  const seen = input.tracking;
  if (!seen || !(seen.click_id || seen.utm_source || seen.utm_medium || seen.utm_campaign || seen.utm_content || seen.utm_term)) return;
  await recordDeclaredTouch({
    organizationId: input.organizationId, contactId: input.contactId, isNew: input.isNew, dedupeKey: input.dedupeKey,
    source: seen.utm_source || "landing", medium: "sitio_web", campaignName: seen.utm_campaign || null,
    utms: { utmSource: seen.utm_source || null, utmMedium: seen.utm_medium || null, utmCampaign: seen.utm_campaign || null, utmContent: seen.utm_content || null, utmTerm: seen.utm_term || null },
    ...(seen.click_id && seen.click_id_type ? { clickId: seen.click_id, clickIdType: seen.click_id_type } : {}),
    landingPath: seen.path || null,
  });
}

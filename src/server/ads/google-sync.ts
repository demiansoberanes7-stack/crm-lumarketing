import { and, eq, gte, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { dailyCampaignQuery, type AdsCampaignRow } from "@/server/google/ads";
import { recordSync } from "@/server/sync-state";
import { googleAdsAccess } from "./google-ads-dashboard";

/** Google corrige lo cobrado durante varios días: cada vuelta vuelve a leer la última semana. */
const REREAD_DAYS = 7;
const FIRST_READ_DAYS = 90;
const PLATFORM = "google_ads";
/** Google limita las consultas por día; cuatro lecturas diarias bastan para un costo por día. */
const EVERY_MS = 6 * 60 * 60_000;
const AFTER_ERROR_MS = 60 * 60_000;

const day = (value: Date) => value.toISOString().slice(0, 10);

/** Filas de Google listas para guardar, una por campaña y día. Pura, para fijar las unidades en una prueba. */
export function dailyRows(organizationId: string, items: AdsCampaignRow[], now = new Date()) {
  return items.flatMap((item) => {
    const campaign = item.campaign?.id;
    const date = item.segments?.date;
    if (!campaign || !date) return [];
    const n = (value: unknown) => Number(value ?? 0) || 0;
    const metrics = item.metrics ?? {};
    return [{
      id: newId("campaignInsight"), organizationId, platform: PLATFORM,
      campaignExternalId: campaign, campaignName: item.campaign?.name ?? null, status: item.campaign?.status ?? null,
      dateStart: date, dateStop: date, currency: item.customer?.currencyCode || "MXN",
      // Google cobra en millonésimas de la moneda; aquí se guardan centavos.
      spendCents: Math.round(n(metrics.costMicros) / 10_000),
      impressions: n(metrics.impressions), clicks: n(metrics.clicks),
      // Google reparte conversiones en fracciones; la exacta queda en `raw`.
      conversions: Math.round(n(metrics.conversions)), conversionValueCents: Math.round(n(metrics.conversionsValue) * 100),
      raw: { conversions: n(metrics.conversions) }, syncedAt: now,
    }];
  });
}

/**
 * Guarda el costo diario de Google Ads. La ventana leída se reemplaza completa:
 * un día que Google corrigió a cero ya no viene en la respuesta y, si solo se
 * actualizara lo que llega, el gasto viejo se quedaría.
 */
export async function syncGoogleAdsCosts(organizationId: string, now = new Date()): Promise<{ saved: number } | { skipped: string } | { error: string }> {
  const access = await googleAdsAccess(organizationId);
  if (access.status !== "ready") return { skipped: access.status };
  const I = schema.campaignInsight;
  const db = getDb();
  const [known] = await db.select({ id: I.id }).from(I).where(scoped(I.organizationId, organizationId, eq(I.platform, PLATFORM))).limit(1);
  // Un día de más hacia adelante: la cuenta puede ir adelante de la hora universal.
  const to = day(new Date(now.getTime() + 86_400_000));
  const from = day(new Date(now.getTime() - (known ? REREAD_DAYS : FIRST_READ_DAYS) * 86_400_000));
  try {
    const rows = dailyRows(organizationId, await access.read(dailyCampaignQuery(from, to)), now);
    await db.transaction(async (tx) => {
      await tx.delete(I).where(and(eq(I.organizationId, organizationId), eq(I.platform, PLATFORM), gte(I.dateStart, from)));
      for (let start = 0; start < rows.length; start += 500) await tx.insert(I).values(rows.slice(start, start + 500));
    });
    await recordSync(organizationId, "google_ads", { records: rows.length, from: new Date(`${from}T00:00:00Z`), to: now, currency: rows[0]?.currency ?? null });
    return { saved: rows.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo leer Google Ads.";
    await recordSync(organizationId, "google_ads", { error: message });
    return { error: message };
  }
}

const state = globalThis as typeof globalThis & { __googleAdsNext?: Map<string, number> };
const nextRun = (state.__googleAdsNext ??= new Map<string, number>());

/** Todas las cuentas a las que ya les toca. La falla de una no detiene a las demás. */
export async function syncDueGoogleAds(now = Date.now()): Promise<void> {
  const L = schema.googleServiceLink;
  const db = getDb();
  const [linked, keys] = await Promise.all([
    db.select({ id: L.organizationId }).from(L).where(and(eq(L.service, "ads"), isNotNull(L.resourceId))),
    db.select({ id: schema.integration.organizationId }).from(schema.integration).where(eq(schema.integration.provider, "google_ads")),
  ]);
  for (const id of new Set([...linked, ...keys].map((row) => row.id))) {
    if ((nextRun.get(id) ?? 0) > now) continue;
    const result = await syncGoogleAdsCosts(id).catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }));
    nextRun.set(id, now + ("error" in result ? AFTER_ERROR_MS : EVERY_MS));
    if ("error" in result) console.warn(`[google-ads] costos de ${id}: ${result.error}`);
  }
}

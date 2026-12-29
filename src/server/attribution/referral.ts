import type { WebhookReferral } from "@/server/inbox/webhook";

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Loose) : null);
const text = (value: unknown, max: number): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : typeof value === "number" ? String(value) : undefined;

/**
 * El anuncio que trajo un mensaje, venga como venga. WhatsApp manda
 * `source_id` y `ctwa_clid`; Messenger e Instagram mandan `ad_id` y `ref`.
 * Zernio reenvía el objeto de Meta en `metadata.referral` y su resumen en
 * `metadata.ad`. Sin un dato de la plataforma devuelve null: nada se supone.
 */
export function readReferral(...sources: unknown[]): WebhookReferral | undefined {
  for (const source of sources) {
    const raw = record(source);
    if (!raw) continue;
    const context = record(raw.ads_context_data);
    const adId = text(raw.ad_id ?? raw.adId, 64);
    const referral: WebhookReferral = {
      source_id: adId ?? text(raw.source_id ?? raw.sourceId, 64),
      source_type: adId ? "ad" : text(raw.source_type ?? raw.sourceType, 50)?.toLowerCase(),
      source_url: text(raw.source_url ?? raw.sourceUrl ?? raw.referer_uri, 1024),
      headline: text(raw.headline ?? context?.ad_title ?? raw.title, 512),
      body: text(raw.body, 2000),
      media_type: text(raw.media_type ?? raw.mediaType, 50),
      ctwa_clid: text(raw.ctwa_clid ?? raw.ctwaClid, 255),
      ...(text(raw.ref, 255) ? { ref: text(raw.ref, 255) } : {}),
    };
    // Un `ref` suelto es un enlace m.me propio, no un anuncio.
    if (referral.ctwa_clid || (referral.source_id && referral.source_type)) {
      return Object.fromEntries(Object.entries(referral).filter(([, value]) => value !== undefined)) as WebhookReferral;
    }
  }
  return undefined;
}

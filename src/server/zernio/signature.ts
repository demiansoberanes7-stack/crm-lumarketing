import { randomBytes } from "node:crypto";
import { getEnv } from "@/lib/env";
import { isChannelEnabled } from "@/server/channels/enabled";
import {
  listAllInstagramCredentials,
  setInstagramWebhookSecret,
} from "@/server/instagram/credentials";
import {
  listAllMessengerCredentials,
  setMessengerWebhookSecret,
} from "@/server/messenger/credentials";
import { listAllTikTokCredentials, setTikTokWebhookSecret } from "@/server/tiktok/credentials";
import {
  createZernioWebhook,
  listZernioWebhooks,
  sameWebhookUrl,
  updateZernioWebhook,
  ZERNIO_REQUIRED_EVENTS,
  type ZernioWebhook,
} from "@/server/zernio/delivery";

/**
 * Firma de los webhooks de Zernio, puesta en los DOS lados a la vez.
 *
 * Zernio firma con UN secreto por endpoint y ese endpoint reparte Messenger,
 * Instagram y TikTok. Pegar el secreto a mano, canal por canal, tenía una
 * trampa: guardarlo aquí sin haberlo puesto allá hace que el CRM rechace con
 * 401 todos los mensajes reales. Aquí se genera, se registra en Zernio y solo
 * entonces se guarda en cada canal que usa la misma llave.
 */

export type ZernioSignedChannel = "messenger" | "instagram" | "tiktok";

type ChannelCredentials = {
  organizationId: string;
  channel: ZernioSignedChannel;
  token: string;
  secret: string | null;
  save: (secret: string) => Promise<void>;
};

/**
 * Los canales de Zernio de TODA la instancia. Cruza organizaciones a propósito:
 * si dos negocios usan la misma llave comparten endpoint y secreto, y cambiarlo
 * solo en uno dejaría al otro rechazando sus mensajes. Nada de esto sale por la
 * API; solo se empareja por la llave que cada negocio ya tiene.
 */
async function allZernioChannels(): Promise<ChannelCredentials[]> {
  const [messenger, instagram, tiktok] = await Promise.all([
    listAllMessengerCredentials(),
    listAllInstagramCredentials(),
    listAllTikTokCredentials(),
  ]);
  return [
    ...messenger.filter((c) => c.source === "zernio").map((c) => ({
      organizationId: c.organizationId,
      channel: "messenger" as const,
      token: c.token,
      secret: c.webhookSecret,
      save: (secret: string) => setMessengerWebhookSecret(c.organizationId, secret),
    })),
    ...instagram.filter((c) => c.source === "zernio").map((c) => ({
      organizationId: c.organizationId,
      channel: "instagram" as const,
      token: c.token,
      secret: c.webhookSecret,
      save: (secret: string) => setInstagramWebhookSecret(c.organizationId, secret),
    })),
    ...tiktok.map((c) => ({
      organizationId: c.organizationId,
      channel: "tiktok" as const,
      token: c.token,
      secret: c.webhookSecret,
      save: (secret: string) => setTikTokWebhookSecret(c.organizationId, secret),
    })),
  ];
}

/** El secreto con el que Zernio ya firma para esta llave, si hay alguno. */
export async function secretForZernioKey(token: string): Promise<string | null> {
  return (await allZernioChannels()).find((c) => c.token === token && c.secret)?.secret ?? null;
}

/** Deja el mismo secreto en todos los canales que usan esta llave. */
export async function shareZernioSecret(token: string, secret: string): Promise<void> {
  for (const c of await allZernioChannels()) {
    if (c.token === token && c.secret !== secret) await c.save(secret);
  }
}

async function zernioChannels(organizationId: string): Promise<ChannelCredentials[]> {
  return (await allZernioChannels()).filter(
    (c) => c.organizationId === organizationId && isChannelEnabled(c.channel)
  );
}

/** Qué canales del negocio verifican la firma de sus entregas. */
export async function zernioSignatureStatus(
  organizationId: string
): Promise<{ channel: ZernioSignedChannel; signed: boolean }[]> {
  return (await zernioChannels(organizationId)).map((c) => ({
    channel: c.channel,
    signed: Boolean(c.secret),
  }));
}

/** Las rutas de ESTA instalación que atienden eventos de Zernio. */
function ownWebhookUrls(): string[] {
  const env = getEnv();
  const base = env.APP_BASE_URL.replace(/\/$/, "");
  return [
    ...(isChannelEnabled("messenger") ? ["messenger"] : []),
    ...(isChannelEnabled("instagram") || isChannelEnabled("tiktok") ? ["ig"] : []),
  ].map((path) => `${base}/api/webhooks/${path}/${env.META_WEBHOOK_VERIFY_TOKEN}`);
}

function pushSecret(token: string, endpoint: ZernioWebhook, secret: string) {
  return updateZernioWebhook(token, {
    webhookId: endpoint.id,
    url: endpoint.url,
    events: endpoint.events,
    isActive: endpoint.isActive,
    secret,
  });
}

/** Genera un secreto nuevo, lo registra en Zernio y lo guarda en el CRM. */
export async function activateZernioSignature(
  organizationId: string
): Promise<{ channels: ZernioSignedChannel[] }> {
  const channels = await zernioChannels(organizationId);
  const urls = ownWebhookUrls();
  for (const token of new Set(channels.map((c) => c.token))) {
    const secret = randomBytes(32).toString("hex");
    const previous = await secretForZernioKey(token);
    const endpoints = (await listZernioWebhooks(token)).filter((w) =>
      urls.some((url) => sameWebhookUrl(url, w.url))
    );

    if (endpoints.length === 0) {
      await createZernioWebhook(token, {
        name: `Zorro Tech CRM (${new URL(urls[0]!).host})`.slice(0, 50),
        url: urls[0]!,
        events: [...ZERNIO_REQUIRED_EVENTS],
        secret,
      });
    } else {
      // Primero Zernio y después el CRM: mientras el CRM no tiene secreto
      // acepta lo firmado, así que activar por primera vez no pierde nada.
      const done: ZernioWebhook[] = [];
      try {
        for (const endpoint of endpoints) {
          await pushSecret(token, endpoint, secret);
          done.push(endpoint);
        }
      } catch (err) {
        // A medias, un endpoint firmaría con una clave que el CRM no conoce.
        if (previous) {
          for (const endpoint of done) await pushSecret(token, endpoint, previous).catch(() => null);
        }
        throw err;
      }
    }
    await shareZernioSecret(token, secret);
  }
  return { channels: channels.map((c) => c.channel) };
}

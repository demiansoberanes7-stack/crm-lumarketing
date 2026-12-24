import { randomBytes } from "node:crypto";
import { getEnv } from "@/lib/env";
import { MetaApiError } from "@/lib/meta/client";
import { zernioFetch } from "@/server/zernio";
import { isChannelEnabled } from "@/server/channels/enabled";
import {
  listAllInstagramCredentials,
  markInstagramReconnectRequired,
  saveInstagramCredentials,
  setInstagramWebhookSecret,
} from "@/server/instagram/credentials";
import {
  listAllMessengerCredentials,
  markMessengerReconnectRequired,
  saveMessengerCredentials,
  setMessengerWebhookSecret,
} from "@/server/messenger/credentials";
import {
  listAllTikTokCredentials,
  markTikTokReconnectRequired,
  saveTikTokCredentials,
  setTikTokWebhookSecret,
} from "@/server/tiktok/credentials";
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
  accountRef: string | null;
  token: string;
  secret: string | null;
  save: (secret: string) => Promise<void>;
  /** Cambia la llave por otra del mismo negocio que sí maneja esta cuenta. */
  adopt: (token: string, secret: string | null) => Promise<void>;
  /** La llave murió: la pantalla del canal pide reconectar. */
  markRejected: () => Promise<void>;
};

/** Cómo llama Zernio a cada canal en `GET /accounts`. */
const PLATFORM: Record<ZernioSignedChannel, string> = {
  messenger: "facebook",
  instagram: "instagram",
  tiktok: "tiktok",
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
      accountRef: c.accountRef,
      token: c.token,
      secret: c.webhookSecret,
      save: (secret: string) => setMessengerWebhookSecret(c.organizationId, secret),
      adopt: (token: string, webhookSecret: string | null) =>
        saveMessengerCredentials({ organizationId: c.organizationId, accountRef: c.accountRef, source: c.source, pageId: c.pageId, pageName: c.pageName, token, webhookSecret }),
      markRejected: () => markMessengerReconnectRequired(c.organizationId),
    })),
    ...instagram.filter((c) => c.source === "zernio").map((c) => ({
      organizationId: c.organizationId,
      channel: "instagram" as const,
      accountRef: c.accountRef,
      token: c.token,
      secret: c.webhookSecret,
      save: (secret: string) => setInstagramWebhookSecret(c.organizationId, secret),
      adopt: (token: string, webhookSecret: string | null) =>
        saveInstagramCredentials({ organizationId: c.organizationId, accountRef: c.accountRef, source: c.source, igUserId: c.igUserId, username: c.username, token, webhookSecret }),
      markRejected: () => markInstagramReconnectRequired(c.organizationId),
    })),
    ...tiktok.map((c) => ({
      organizationId: c.organizationId,
      channel: "tiktok" as const,
      accountRef: c.accountRef,
      token: c.token,
      secret: c.webhookSecret,
      save: (secret: string) => setTikTokWebhookSecret(c.organizationId, secret),
      adopt: (token: string, webhookSecret: string | null) =>
        saveTikTokCredentials({ organizationId: c.organizationId, accountRef: c.accountRef, tiktokUserId: c.tiktokUserId, username: c.username, token, webhookSecret }),
      markRejected: () => markTikTokReconnectRequired(c.organizationId),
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

const isRejectedKey = (err: unknown) => err instanceof MetaApiError && err.isAuthError;

/** Los endpoints de ESTA instalación que ve una llave. */
async function ownEndpoints(token: string, urls: string[]): Promise<ZernioWebhook[]> {
  return (await listZernioWebhooks(token)).filter((w) => urls.some((url) => sameWebhookUrl(url, w.url)));
}

/**
 * Los canales cuyas entregas firma alguno de estos endpoints. No basta con
 * comparar la llave: dos llaves de la misma cuenta de Zernio comparten endpoint,
 * y cambiar el secreto con una dejaría a la otra rechazando sus mensajes.
 */
async function channelsBehind(
  token: string,
  endpoints: ZernioWebhook[],
  urls: string[]
): Promise<ChannelCredentials[]> {
  const all = await allZernioChannels();
  const ids = new Set(endpoints.map((e) => e.id));
  const tokens = new Set([token]);
  if (ids.size > 0) {
    for (const other of new Set(all.map((c) => c.token))) {
      if (other === token) continue;
      // Una llave muerta no se puede consultar; cualquier otro fallo detiene
      // la activación ANTES de cambiar nada.
      const seen = await ownEndpoints(other, urls).catch((err: unknown) => {
        if (isRejectedKey(err)) return [];
        throw err;
      });
      if (seen.some((e) => ids.has(e.id))) tokens.add(other);
    }
  }
  const secrets = new Set(all.filter((c) => tokens.has(c.token) && c.secret).map((c) => c.secret));
  return all.filter((c) => tokens.has(c.token) || (c.secret !== null && secrets.has(c.secret)));
}

/** Genera un secreto, lo registra en Zernio y lo guarda en los canales que firma. */
async function signKey(token: string, urls: string[]): Promise<void> {
  const secret = randomBytes(32).toString("hex");
  const endpoints = await ownEndpoints(token, urls);
  const affected = await channelsBehind(token, endpoints, urls);
  const previous = affected.find((c) => c.token === token && c.secret)?.secret
    ?? affected.find((c) => c.secret)?.secret
    ?? null;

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
  for (const c of affected) await c.save(secret);
}

/** ¿Esta llave maneja la cuenta conectada en el canal? */
async function keyManages(token: string, channel: ChannelCredentials): Promise<boolean> {
  const res = (await zernioFetch(`/accounts?platform=${PLATFORM[channel.channel]}`, { token })) as {
    accounts?: { _id?: unknown }[];
  } | null;
  return Array.isArray(res?.accounts) && res.accounts.some((a) => a?._id === channel.accountRef);
}

export type SignatureResult = {
  channels: ZernioSignedChannel[];
  /** Canales cuya llave Zernio ya no acepta y que nadie más del negocio cubre. */
  rejected: { channel: ZernioSignedChannel; tokenLast4: string }[];
};

/**
 * Activa la firma de los canales del negocio que no la tienen; si ya la tienen
 * todos, cambia la clave.
 *
 * Cada llave va por su cuenta: una revocada en Instagram no impide firmar
 * Messenger. Si otra llave del MISMO negocio maneja la cuenta del canal, se usa
 * esa; si no, se informa qué canal necesita una llave nueva.
 */
export async function activateZernioSignature(organizationId: string): Promise<SignatureResult> {
  const urls = ownWebhookUrls();
  const before = await zernioChannels(organizationId);
  const pending = before.some((c) => !c.secret) ? before.filter((c) => !c.secret) : before;

  const dead = new Set<string>();
  for (const token of new Set(pending.map((c) => c.token))) {
    try {
      await signKey(token, urls);
    } catch (err) {
      if (!isRejectedKey(err)) throw err;
      dead.add(token);
    }
  }

  const rejected: SignatureResult["rejected"] = [];
  for (const channel of pending.filter((c) => dead.has(c.token))) {
    let adopted = false;
    for (const token of new Set(before.map((c) => c.token).filter((t) => !dead.has(t)))) {
      if (!(await keyManages(token, channel).catch(() => false))) continue;
      await channel.adopt(token, await secretForZernioKey(token));
      adopted = true;
      break;
    }
    if (!adopted) {
      await channel.markRejected();
      rejected.push({ channel: channel.channel, tokenLast4: channel.token.slice(-4) });
    }
  }
  return {
    channels: before.map((c) => c.channel).filter((c) => !rejected.some((r) => r.channel === c)),
    rejected,
  };
}

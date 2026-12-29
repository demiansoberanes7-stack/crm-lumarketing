import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isChannelEnabled } from "@/server/channels/enabled";
import { ingestZernioCommentWebhook } from "@/server/comments/sync";
import { readReferral } from "@/server/attribution/referral";
import { FB_PREFIX } from "@/server/inbox/identity";
import { ingestInboundMessage } from "@/server/inbox/ingest";
import { zernioAudioMedia } from "@/server/voice/zernio-media";
import {
  getMessengerCredentialsByAccountRef,
  getMessengerCredentialsByPageId,
} from "@/server/messenger/credentials";
import type { WebhookReferral } from "@/server/inbox/webhook";
import { fetchMessengerProfileName } from "@/server/messenger/send";
import { zernioSentAtSeconds, type ZernioEvent } from "@/server/zernio";
import { safeDiagnosticText } from "@/server/diagnostics/redact";

/**
 * 017 — Adaptadores de entrada del canal de Messenger.
 *
 * Dos fuentes con formatos que no se parecen: Meta manda los mensajes de la
 * página con `object: "page"` y la forma `entry[].messaging[]`; Zernio manda un
 * evento plano con `account`. Cada una se normaliza aquí y de ahí en adelante
 * corre el MISMO núcleo de ingesta que ya resuelve contacto, conversación,
 * idempotencia y bus de eventos (SSE).
 *
 * Los normalizadores son funciones puras para poder probarlos sin base de
 * datos: qué se ingiere y qué se descarta (echos, acuses, postbacks, otra
 * plataforma) es la parte que más fácil se rompe cuando el proveedor cambia un
 * campo.
 */

/** Un mensaje entrante ya en la forma que entiende el núcleo. */
export type MessengerInbound = {
  /** Llave de enrutado: la página (Meta) o la cuenta de Zernio. */
  routeKey: string;
  /** Page-Scoped ID del remitente: la identidad del contacto (`fb:<PSID>`). */
  psid: string;
  /** Id del mensaje en la plataforma, para deduplicar. */
  messageId: string;
  text: string | null;
  /** Tipo para la bandeja: text | image | video | audio | document | sticker | unsupported */
  type: string;
  /** Segundos desde epoch, como lo consume el núcleo. */
  timestamp: string;
  /** Nombre del perfil si la fuente lo entrega (Zernio sí, Meta no). */
  profileName: string | null;
  /** Hilo en la plataforma de origen: hace falta para responder por Zernio. */
  threadRef: string | null;
  /** Nota de voz descargable; solo por Zernio. */
  media?: ReturnType<typeof zernioAudioMedia>;
  /** El anuncio que lo trajo, si la plataforma lo dijo. */
  referral?: WebhookReferral;
};

type MetaPagePayload = {
  object?: string;
  entry?: Array<{
    id?: string;
    time?: number;
    messaging?: Array<{
      sender?: { id?: string };
      recipient?: { id?: string };
      timestamp?: number;
      referral?: unknown;
      message?: {
        referral?: unknown;
        mid?: string;
        text?: string;
        is_echo?: boolean;
        attachments?: Array<{
          type?: string;
          payload?: { url?: string; sticker_id?: number };
        }>;
      };
      postback?: unknown;
      delivery?: unknown;
      read?: unknown;
    }>;
  }>;
};

/**
 * Tipos de adjunto → tipo de mensaje del CRM. En la v1 el adjunto no se
 * descarga (ambas fuentes lo entregan como URL temporal, no como id de media):
 * el mensaje entra con su tipo para que la bandeja enseñe "📎 Imagen" en vez
 * de perder el mensaje, y el operador sepa que hay algo que ver.
 */
const ATTACHMENT_TYPE: Record<string, string> = {
  image: "image",
  video: "video",
  audio: "audio",
  file: "document",
  document: "document",
};

/** Plataformas con las que Zernio nombra a Messenger. */
const ZERNIO_MESSENGER_PLATFORMS = new Set(["facebook", "messenger"]);

export function normalizeMetaPagePayload(payload: unknown): MessengerInbound[] {
  const body = payload as MetaPagePayload | null;
  if (!body || body.object !== "page") return [];

  const out: MessengerInbound[] = [];
  for (const entry of body.entry ?? []) {
    const pageId = entry.id;
    if (!pageId) continue;

    for (const m of entry.messaging ?? []) {
      const msg = m.message;
      // Acuses de entrega/lectura y postbacks no son mensajes: nada que
      // enseñar en la bandeja.
      if (!msg) continue;
      // Los echos son lo que la página mandó desde su propia bandeja de
      // Facebook. Fuera del alcance de la v1: se ignoran sin ruido.
      if (msg.is_echo) continue;

      const psid = m.sender?.id;
      const mid = msg.mid;
      if (!psid || !mid) continue;

      const text =
        typeof msg.text === "string" && msg.text.length > 0 ? msg.text : null;
      const type = resolveType(text, msg.attachments?.[0]);
      if (!type) continue; // ni texto ni adjunto: no hay nada que ingerir
      const referral = readReferral(msg.referral, m.referral);

      out.push({
        routeKey: pageId,
        psid,
        messageId: mid,
        text,
        type,
        timestamp: String(
          m.timestamp ? Math.floor(m.timestamp / 1000) : Math.floor(Date.now() / 1000)
        ),
        // Meta no manda nombre ni usuario en el webhook: se consulta aparte.
        profileName: null,
        threadRef: null,
        ...(referral ? { referral } : {}),
      });
    }
  }
  return out;
}

/**
 * Evento de Zernio. El MISMO webhook trae Instagram, WhatsApp y X si esas
 * cuentas están conectadas: sin el filtro de plataforma acabaríamos ingiriendo
 * otro canal como si fueran mensajes de la página.
 */
export function normalizeZernioEvent(payload: unknown): MessengerInbound[] {
  const evt = payload as ZernioEvent | null;
  if (!evt || typeof evt !== "object") return [];

  const platform = (evt.account?.platform ?? "").toLowerCase();
  if (!ZERNIO_MESSENGER_PLATFORMS.has(platform)) return [];
  if (evt.event !== "message.received") return [];
  if (evt.message?.direction && evt.message.direction !== "incoming") return [];

  const accountRef = evt.account?.id;
  const psid = evt.message?.sender?.id;
  const messageId = evt.message?.id;
  if (!accountRef || !psid || !messageId) return [];

  const text =
    typeof evt.message?.text === "string" && evt.message.text.length > 0
      ? evt.message.text
      : null;
  const type = resolveType(text, evt.message?.attachments?.[0]);
  if (!type) return [];

  const sender = evt.message?.sender;
  const referral = readReferral(evt.metadata?.referral, evt.metadata?.ad);
  return [
    {
      routeKey: accountRef,
      psid,
      messageId,
      text,
      type,
      timestamp: zernioSentAtSeconds(evt.message?.sentAt),
      profileName:
        sender?.name?.trim() ||
        (sender?.username ? `@${sender.username}` : null),
      // Opaco por contrato: se guarda tal cual y no se parsea. Es lo que hace
      // falta para responder por Zernio.
      threadRef: evt.message?.conversationId ?? null,
      ...(referral ? { referral } : {}),
      ...(type === "audio" ? { media: zernioAudioMedia("messenger", accountRef, evt.message) } : {}),
    },
  ];
}

function resolveType(
  text: string | null,
  attachment: { type?: string; payload?: { sticker_id?: number } } | undefined
): string | null {
  if (text) return "text";
  if (!attachment) return null;
  if (attachment.payload?.sticker_id) return "sticker";
  return ATTACHMENT_TYPE[attachment.type ?? ""] ?? "unsupported";
}

async function contactExists(
  organizationId: string,
  identity: string
): Promise<boolean> {
  const rows = await getDb()
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(
      and(
        eq(schema.contact.organizationId, organizationId),
        eq(schema.contact.channel, "messenger"),
        eq(schema.contact.waIdentity, identity)
      )
    )
    .limit(1);
  return rows.length > 0;
}

export async function processMetaPagePayload(
  payload: unknown,
  options: { retryOnItemError?: boolean } = {}
): Promise<void> {
  await ingestAll(normalizeMetaPagePayload(payload), "meta", options);
}

export async function processZernioMessengerEvent(
  payload: unknown,
  options: { retryOnItemError?: boolean } = {}
): Promise<void> {
  const evt = payload as ZernioEvent | null;
  // comment.received NO es un mensaje: el normalizador de mensajes lo descarta
  // (y con razón, no tiene sender ni mid). Se atiende aquí, antes de esa vía.
  if (evt?.event === "comment.received") {
    await ingestZernioMessengerComment(payload, evt);
    return;
  }
  await ingestAll(normalizeZernioEvent(payload), "zernio", options);
}

/**
 * Comentario público en una publicación de la página (Facebook), vía el
 * comment.received de Zernio. Los comentarios entran al canal `comments` de la
 * Bandeja —con la IA apagada: el reply es público y lo publica una persona— y
 * el poller de respaldo también los cubre.
 */
async function ingestZernioMessengerComment(
  payload: unknown,
  evt: ZernioEvent
): Promise<void> {
  const platform = (evt.account?.platform ?? "").toLowerCase();
  if (!ZERNIO_MESSENGER_PLATFORMS.has(platform)) return;
  // El canal de Comentarios apagado = la superficie no existe (ADR-001).
  if (!isChannelEnabled("comments")) return;

  const accountRef = evt.account?.id;
  if (!accountRef) return;
  const creds = await getMessengerCredentialsByAccountRef(accountRef);
  if (!creds) {
    console.warn(
      `[messenger] comentario para una cuenta desconocida (${accountRef}): ` +
        "guarda la conexión en Configuración → Messenger para recibir comentarios"
    );
    return;
  }
  if (creds.source !== "zernio") {
    console.warn(
      `[messenger] payload de Zernio en una instancia configurada como ` +
        `'${creds.source}': descartado`
    );
    return;
  }

  await ingestZernioCommentWebhook(creds.organizationId, payload, "messenger");
}

async function ingestAll(
  events: MessengerInbound[],
  source: "zernio" | "meta",
  options: { retryOnItemError?: boolean } = {}
): Promise<void> {
  const failures: unknown[] = [];
  for (const evt of events) {
    try {
      const creds =
        source === "meta"
          ? await getMessengerCredentialsByPageId(evt.routeKey)
          : await getMessengerCredentialsByAccountRef(evt.routeKey);

      if (!creds) {
        console.warn(
          `[messenger] evento para una cuenta desconocida (${evt.routeKey}): ` +
            "guarda la conexión en Configuración → Messenger para recibir mensajes"
        );
        continue;
      }
      if (creds.source !== source) {
        // Defensa en profundidad: si esta instancia no habla con esa fuente, un
        // payload con su forma no puede ser legítimo aunque llegue por la URL
        // correcta. Sin esto, la única barrera de la forma ajena es la URL.
        console.warn(
          `[messenger] payload de ${source} en una instancia configurada como ` +
            `'${creds.source}': descartado`
        );
        continue;
      }

      const identity = `${FB_PREFIX}${evt.psid}`;
      // El nombre se resuelve UNA vez, la primera que se ve al PSID: después el
      // contacto ya existe y el nombre que tenga (o el que editó el operador)
      // manda. Consultarlo en cada mensaje sería un viaje al proveedor por
      // renglón.
      const profileName =
        evt.profileName ??
        ((await contactExists(creds.organizationId, identity))
          ? null
          : await fetchMessengerProfileName(creds, evt.psid));

      await ingestInboundMessage({
        organizationId: creds.organizationId,
        identity: {
          identity,
          channel: "messenger",
          phone: null,
          waUserId: null,
          profileName,
        },
        // Prefijado para que no colisione jamás con un id de WhatsApp ni de
        // Instagram en el índice único de mensajes.
        waMessageId: `fb_${evt.messageId}`,
        type: evt.type,
        text: evt.text,
        media: evt.media ?? null,
        timestamp: evt.timestamp,
        threadRef: evt.threadRef,
        referral: evt.referral,
      });
    } catch (err) {
      console.error(
        "[messenger] error procesando evento individual:",
        safeDiagnosticText(err instanceof Error ? err.message : String(err))
      );
      failures.push(err);
    }
  }
  if (options.retryOnItemError && failures.length > 0) {
    throw new Error(`${failures.length} evento(s) de Messenger no se procesaron`);
  }
}

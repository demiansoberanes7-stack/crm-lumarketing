import { notifySoon, recordEvent } from "@/server/notifications/events";
import { and, eq, gte, ne, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { normalizeMx } from "@/lib/meta/client";
import { publish } from "@/server/events/bus";
import { publishWebhook } from "@/server/webhooks/dispatcher";
import { getCredentialsByPhoneNumberId } from "@/server/whatsapp/credentials";
import { safeDiagnosticText } from "@/server/diagnostics/redact";
import { recordDiagnostic } from "@/server/diagnostics/logger";
import { ensureAssetAvailable } from "@/server/whatsapp/media";
import type { Channel } from "@/lib/channels";
import { distributeContact } from "@/server/distribution/assign";
import {
  interactiveReplyText,
  isSupportedMetaMessageType,
  type WebhookMediaPayload,
  type WebhookMessage,
  type WebhookReferral,
  type WebhookValue,
} from "@/server/inbox/webhook";
import {
  getOrCreateContactByIdentity,
  resolveIdentity,
  type ResolvedIdentity,
} from "@/server/inbox/identity";
import { applyStatusUpdate } from "@/server/inbox/status";
import { atribucionEnabled } from "@/server/attribution/flag";
import { recordAttribution } from "@/server/attribution/store";
import { recordReferralTouch } from "@/server/attribution/touch";
import { onLeadActivity } from "@/server/inbox/lead-activity";
import { captureContactPhoneFromText } from "@/server/inbox/phone-capture";
import { requeueWaitingBroadcasts } from "@/server/broadcasts/requeue";
import { maybeRunAgentTurn } from "@/server/ai/trigger";
import { isTranscriptionEnabled } from "@/lib/env";
import { spokenText, VOICE_MARKER } from "@/server/voice/notes";
import { enqueueVoiceTranscription } from "@/server/voice/queue";
import { ZERNIO_INBOX_PROVIDER, type ZernioInboxRef } from "@/server/voice/zernio-media";
import type { MessageCommentDto, MessageDto, MessageMediaDto } from "@/lib/types";

/** Pasado este plazo, un mensaje entrante ya no recibe respuesta automática. */
const MAX_AUTO_ANSWER_AGE_MS = 24 * 60 * 60_000;

/** Tipos con archivo binario en Graph (008). */
const BINARY_MEDIA_TYPES = new Set([
  "image",
  "video",
  "audio",
  "document",
  "sticker",
] as const);

type MediaInput = {
  kind: (typeof schema.mediaAsset.$inferSelect)["kind"];
  waMediaId: string | null;
  mimeType: string | null;
  fileName: string | null;
  caption: string | null;
  payload: unknown;
  fetchStatus: "available" | "pending";
  /** Audio de Instagram o Messenger: se pide a Zernio por mensaje, no por id de media. */
  inboxRef?: { accountId: string; ref: ZernioInboxRef };
};

/**
 * 008 — Extrae el adjunto de un mensaje del webhook (entrante o echo).
 * Tolerante: payload incompleto → null (el mensaje se conserva sin adjunto).
 */
export function mediaInputFrom(msg: WebhookMessage): MediaInput | null {
  if (msg.type === "location" && msg.location) {
    const { latitude, longitude } = msg.location;
    if (typeof latitude !== "number" || typeof longitude !== "number") {
      return null;
    }
    return {
      kind: "location",
      waMediaId: null,
      mimeType: null,
      fileName: null,
      caption: null,
      payload: msg.location,
      fetchStatus: "available",
    };
  }
  if (msg.type === "contacts" && Array.isArray(msg.contacts) && msg.contacts.length) {
    return {
      kind: "contacts",
      waMediaId: null,
      mimeType: null,
      fileName: null,
      caption: null,
      payload: msg.contacts,
      fetchStatus: "available",
    };
  }
  if ((BINARY_MEDIA_TYPES as Set<string>).has(msg.type)) {
    const media = msg[msg.type as "image" | "video" | "audio" | "document" | "sticker"] as
      | WebhookMediaPayload
      | undefined;
    if (!media?.id) return null;
    return {
      kind: msg.type as MediaInput["kind"],
      waMediaId: media.id,
      mimeType: media.mime_type ?? null,
      fileName: media.filename ?? null,
      caption: media.caption ?? null,
      payload: null,
      fetchStatus: "pending",
    };
  }
  return null;
}

/**
 * Crea el media_asset de un mensaje recién insertado y dispara la descarga en
 * segundo plano si hay binario. Jamás lanza hacia el webhook (FR-013).
 */
async function attachMediaAsset(
  organizationId: string,
  messageId: string,
  media: MediaInput
): Promise<typeof schema.mediaAsset.$inferSelect | null> {
  try {
    const db = getDb();
    const assetId = newId("mediaAsset");
    await db
      .insert(schema.mediaAsset)
      .values({
        id: assetId,
        organizationId,
        kind: media.kind,
        waMediaId: media.waMediaId,
        mimeType: media.mimeType,
        fileName: media.fileName,
        caption: media.caption,
        payload: media.payload ?? null,
        fetchStatus: media.fetchStatus,
        ...(media.inboxRef
          ? {
              provider: ZERNIO_INBOX_PROVIDER,
              providerAccount: media.inboxRef.accountId,
              providerRef: JSON.stringify(media.inboxRef.ref),
            }
          : {}),
      });
    await db
      .update(schema.message)
      .set({ mediaAssetId: assetId })
      .where(eq(schema.message.id, messageId));
    const [asset] = await db
      .select()
      .from(schema.mediaAsset)
      .where(eq(schema.mediaAsset.id, assetId))
      .limit(1);
    return asset ?? null;
  } catch (err) {
    console.warn(`[media] no se pudo registrar el adjunto de ${messageId}:`, err);
    return null;
  }
}

/**
 * Alta/resolución de contacto por teléfono (alta manual / seeds). La ingesta
 * del webhook usa `getOrCreateContactByIdentity` (003) — este helper deriva la
 * identidad del teléfono normalizado y delega ahí.
 */
export async function getOrCreateContact(
  organizationId: string,
  phone: string,
  name?: string | null
) {
  const normalized = normalizeMx(phone);
  return getOrCreateContactByIdentity(organizationId, {
    identity: normalized,
    phone: normalized,
    waUserId: null,
    profileName: name ?? null,
  });
}

export async function getOrCreateConversation(
  organizationId: string,
  contactId: string,
  opts?: { channel?: Channel; threadRef?: string | null }
) {
  const db = getDb();
  const convId = newId("conversation");
  await db
    .insert(schema.conversation)
    .values({
      id: convId,
      organizationId,
      contactId,
      channel: opts?.channel ?? "whatsapp",
      channelThreadRef: opts?.threadRef ?? null,
    })
    .onConflictDoNothing();
  const [inserted] = await db
    .select()
    .from(schema.conversation)
    .where(eq(schema.conversation.id, convId))
    .limit(1);
  if (inserted) {
    // Webhooks de salida, solo cuando la fila es NUEVA. El Laboratorio inserta
    // sus conversaciones de prueba a mano con `isTest: true` y nunca pasa por
    // aquí, así que un simulacro jamás sale notificado al exterior.
    publishWebhook(organizationId, "conversation.created", {
      conversationId: inserted.id,
      contactId: inserted.contactId,
      channel: inserted.channel,
      isTest: inserted.isTest,
    });
    return inserted;
  }

  const rows = await db
    .select()
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.contactId, contactId),
        eq(schema.conversation.isTest, false)
      )
    )
    .limit(1);
  const existing = rows[0];
  if (!existing) throw new Error("conversación no encontrada tras upsert");
  // 014: el hilo de la plataforma puede aparecer despues (o cambiar); se
  // guarda en cuanto se conoce para poder responder.
  if (opts?.threadRef && existing.channelThreadRef !== opts.threadRef) {
    await db
      .update(schema.conversation)
      .set({ channelThreadRef: opts.threadRef, updatedAt: new Date() })
      .where(eq(schema.conversation.id, existing.id));
    existing.channelThreadRef = opts.threadRef;
  }
  return existing;
}

/**
 * Procesa el `value` de un cambio `messages` del webhook: mensajes entrantes
 * (idempotentes por wa_message_id) y actualizaciones de estado.
 */
export async function processMessagesValue(
  value: WebhookValue,
  options: { retryOnItemError?: boolean } = {}
): Promise<void> {
  const itemErrors: unknown[] = [];
  const phoneNumberId = value.metadata?.phone_number_id;
  if (!phoneNumberId) return;

  const credentials = await getCredentialsByPhoneNumberId(phoneNumberId);
  if (!credentials) {
    // Caso típico: webhook/override configurado ANTES de guardar la conexión
    // en el wizard — el evento llega pero no hay a qué organización enrutarlo.
    console.warn(
      `[webhook] evento para phone_number_id desconocido (${phoneNumberId}): ` +
        "guarda la conexión en Configuración → WhatsApp para recibir mensajes"
    );
    return;
  }

  const organizationId = credentials.organizationId;

  for (const status of value.statuses ?? []) {
    try {
      await applyStatusUpdate(organizationId, status);
    } catch (err) {
      // Continúa con los demás elementos; el worker durable reintenta el sobre
      // después de procesar el resto del lote.
      console.error(
        `[webhook] error procesando estado ${status.id ?? "?"}:`,
        safeDiagnosticText(err instanceof Error ? err.message : String(err))
      );
      itemErrors.push(err);
    }
  }
  const { whatsappProvider } = await import("@/server/whatsapp/provider");
  if (await whatsappProvider(organizationId) !== "meta") {
    if (options.retryOnItemError && itemErrors.length > 0) {
      throw new Error(`${itemErrors.length} elemento(s) del webhook WhatsApp no se procesaron`);
    }
    return;
  }

  for (const msg of value.messages ?? []) {
    if (!isSupportedMetaMessageType(msg.type)) {
      await recordDiagnostic({ organizationId, source: "webhook", code: "webhook_unsupported_message", severity: "warning", metadata: { event: msg.type } });
      continue;
    }
    // Un error por mensaje (carrera de upsert, fallo de BD, media roto) no
    // debe abortar el RESTO del batch; en modo durable se reintentará el sobre.
    try {
      const resolved = resolveIdentity(msg, value.contacts);
      if (!resolved) {
        // Mensaje sin NINGUNA identidad utilizable (ni teléfono ni BSUID):
        // registrar y descartar — jamás reventar el webhook (003).
        console.warn(
          `[webhook] mensaje ${msg.id} sin identidad utilizable (sin from ni from_user_id): descartado`
        );
        continue;
      }
      await ingestInboundMessage({
        organizationId,
        identity: resolved,
        waMessageId: msg.id,
        type: msg.type,
        text: msg.text?.body ?? interactiveReplyText(msg) ?? null,
        timestamp: msg.timestamp,
        media: mediaInputFrom(msg),
        referral: msg.referral ?? null,
      });
    } catch (err) {
      console.error(
        `[webhook] error procesando mensaje ${msg.id}:`,
        safeDiagnosticText(err instanceof Error ? err.message : String(err))
      );
      itemErrors.push(err);
    }
  }
  if (options.retryOnItemError && itemErrors.length > 0) {
    throw new Error(`${itemErrors.length} elemento(s) del webhook WhatsApp no se procesaron`);
  }
}

/**
 * 008 — Echoes de coexistence (`smb_message_echoes`): mensajes que el dueño
 * envió A MANO desde la app de WhatsApp Business del teléfono. Se registran
 * como salientes `origin='manual'` y pausan la IA (decisión del dueño
 * 2026-08-04). JAMÁS tocan la ventana de 24 h ni disparan al agente.
 */
export async function processEchoesValue(
  value: WebhookValue,
  options: { retryOnItemError?: boolean } = {}
): Promise<void> {
  const phoneNumberId = value.metadata?.phone_number_id;
  if (!phoneNumberId) return;

  const credentials = await getCredentialsByPhoneNumberId(phoneNumberId);
  if (!credentials) {
    console.warn(
      `[webhook] echo para phone_number_id desconocido (${phoneNumberId}): descartado`
    );
    return;
  }

  // Meta documenta `message_echoes`; parser tolerante a `messages` (R1).
  const echoes = value.message_echoes ?? value.messages ?? [];
  const itemErrors: unknown[] = [];
  for (const echo of echoes) {
    if (!isSupportedMetaMessageType(echo.type)) {
      await recordDiagnostic({ organizationId: credentials.organizationId, source: "webhook", code: "webhook_unsupported_message", severity: "warning", metadata: { event: echo.type } });
      continue;
    }
    if (!echo.to) {
      console.warn(`[webhook] echo ${echo.id} sin destinatario: descartado`);
      continue;
    }
    try {
      await ingestManualEcho(credentials.organizationId, echo);
    } catch (err) {
      // Un echo malformado no debe abortar el resto del lote.
      console.error(
        `[webhook] error procesando echo ${echo.id}:`,
        safeDiagnosticText(err instanceof Error ? err.message : String(err))
      );
      itemErrors.push(err);
    }
  }
  if (options.retryOnItemError && itemErrors.length > 0) {
    throw new Error(`${itemErrors.length} echo(s) del webhook WhatsApp no se procesaron`);
  }
}

async function ingestManualEcho(
  organizationId: string,
  echo: WebhookMessage
): Promise<void> {
  const db = getDb();
  const identity = normalizeMx(echo.to!);

  const { contact } = await getOrCreateContactByIdentity(organizationId, {
    identity,
    phone: identity,
    waUserId: null,
    profileName: null,
  });
  const conversation = await getOrCreateConversation(organizationId, contact.id);

  const waTimestamp = toDate(echo.timestamp);

  // Idempotencia dura: los mensajes ya registrados (o echoes repetidos) no
  // duplican efectos — mismo wa_message_id → sin inserción ni handoff extra.
  const msgId = newId("message");
  await db
    .insert(schema.message)
    .values({
      id: msgId,
      organizationId,
      conversationId: conversation.id,
      waMessageId: echo.id,
      direction: "out",
      type: echo.type,
      text: echo.text?.body ?? interactiveReplyText(echo) ?? null,
      status: "sent",
      origin: "manual",
      waTimestamp,
    })
    .onConflictDoNothing({ target: [schema.message.waMessageId] });
  const [message] = await db
    .select()
    .from(schema.message)
    .where(eq(schema.message.id, msgId))
    .limit(1);
  if (!message) return; // duplicado

  const mediaInput = mediaInputFrom(echo);
  const asset = mediaInput
    ? await attachMediaAsset(organizationId, message.id, mediaInput)
    : null;
  // Meta borra sus copias a los 30 días: esperar a que alguien abra la foto la
  // perdía. Sin bloquear: si falla, se reintenta al abrirla.
  if (asset?.fetchStatus === "pending") {
    void ensureAssetAvailable(organizationId, asset.id).catch(() => undefined);
  }

  // Solo lastMessageAt: un mensaje del negocio NUNCA abre la ventana de 24 h.
  await db
    .update(schema.conversation)
    .set({ lastMessageAt: waTimestamp, updatedAt: new Date() })
    .where(eq(schema.conversation.id, conversation.id));

  // Pausa automática de la IA, idempotente y atómica (solo si no hay handoff).
  const paused = await db
    .update(schema.conversation)
    .set({
      aiEnabled: false,
      handoffAt: new Date(),
      handoffReason: "manual_reply",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.conversation.id, conversation.id),
        sql`${schema.conversation.handoffAt} is null`
      )
    )
    .returning({ id: schema.conversation.id });
  // Si la IA ya estaba apagada a mano, ese aviso ya salió.
  if (paused.length > 0 && conversation.aiEnabled) {
    void recordEvent({ organizationId, type: "conversation.handoff", subject: { type: "conversation", id: conversation.id }, data: { reason: "manual_reply" }, actorUserId: null });
  }
  console.log(
    `[webhook] respuesta manual del dueño en ${conversation.id} — IA pausada (manual_reply)`
  );

  // La respuesta del dueño ES actividad del lead: sin esto, atender desde el
  // teléfono dejaba el pipeline con un lastActivityAt viejo y el embudo
  // mentía sobre a quién se le está siguiendo. Es seguro para el disparo de
  // inactividad porque ese usa coalesce(lastInboundAt, …) y prioriza la última
  // entrada del cliente, no la salida del negocio.
  // Un fallo al anotar actividad no debe descartar la confirmación del echo.
  try {
    await onLeadActivity(organizationId, contact.id, waTimestamp);
  } catch (err) {
    console.error(`[pipeline] no se pudo registrar actividad del contacto ${contact.id}:`, err);
  }

  publish(organizationId, {
    type: "message.new",
    data: {
      conversationId: conversation.id,
      message: serializeMessage(message, asset),
    },
  });
  publish(organizationId, {
    type: "conversation.updated",
    data: { conversation: { id: conversation.id } },
  });
}

/**
 * Ingesta de un mensaje entrante.
 *
 * Devuelve la conversación y el mensaje persistidos (o `null` si la fila no
 * pertenece a la organización/conversación esperada). El chat del sitio lo
 * necesita para lanzar el turno del agente DESPUÉS de contestarle al visitante,
 * sin repetir aquí la resolución de identidad.
 */
export async function ingestInboundMessage(input: {
  organizationId: string;
  identity: ResolvedIdentity;
  waMessageId: string;
  type: string;
  text: string | null;
  timestamp: string;
  media?: MediaInput | null;
  /** 014: hilo en la plataforma de origen (Zernio); null en WhatsApp. */
  threadRef?: string | null;
  suppressAi?: boolean;
  /** 016: origen del anuncio, si el mensaje vino de uno. */
  referral?: WebhookReferral | null;
}): Promise<{ conversationId: string; messageId: string } | null> {
  const db = getDb();
  const { organizationId } = input;

  const { contact, isNew } = await getOrCreateContactByIdentity(
    organizationId,
    input.identity
  );
  const conversation = await getOrCreateConversation(
    organizationId,
    contact.id,
    { channel: contact.channel as Channel, threadRef: input.threadRef ?? null }
  );

  // 016 — Si el mensaje viene de un anuncio, capturar su origen ANTES del
  // dedup de mensaje: es idempotente por sí mismo (el primer referral gana) y
  // así un reintento de Meta que llegue con el referral no lo pierde por
  // haberse cortado antes en el dedup. Solo con la bandera encendida: una
  // instancia que no atribuye no guarda identificadores de clic (ADR-001).
  if (input.referral && atribucionEnabled()) {
    await recordAttribution({
      organizationId,
      contactId: contact.id,
      conversationId: conversation.id,
      referral: input.referral,
    });
    // Y el ÚLTIMO toque en `attribution_event` (UTMs de la URL del anuncio,
    // clic, campaña). El primero ya se anotó al nacer la oportunidad.
    await recordReferralTouch({
      organizationId,
      contactId: contact.id,
      conversationId: conversation.id,
      referral: input.referral,
      dedupeKey: `msg:${input.waMessageId}`,
      occurredAt: toDate(input.timestamp),
    });
  }

  const waTimestamp = toDate(input.timestamp);
  // Un mensaje recuperado días después entra a la bandeja para que lo vea el
  // equipo, pero ni el agente ni los flujos contestan a algo tan viejo.
  const tooOldToAnswer = Date.now() - waTimestamp.getTime() > MAX_AUTO_ANSWER_AGE_MS;

  // Idempotencia por wa_message_id. Si una ejecución anterior dejó el mensaje
  // persistido pero se cortó antes de actualizar ventana/pipeline/agente, una
  // reentrega repara esas consecuencias sin insertar otro mensaje ni sumar
  // unreadCount dos veces.
  const msgId = newId("message");

  // Los valores interpolados directamente en `sql` usan el encoder noop de
  // Drizzle. Postgres.js + el serializer transparente de Drizzle espera un
  // string para OID 1184, así que una Date cruda termina en Buffer.byteLength
  // y aborta la ingesta. Param con el encoder de timestamp la convierte a ISO.
  const timestampParam = sql.param(waTimestamp, schema.conversation.lastInboundAt);
  const windowPatch = () => ({
    // GREATEST: los webhooks de Meta pueden llegar fuera de orden (o
    // reintentados); sin esto un mensaje viejo retrocedía el marcador de
    // última entrada y el barrido de inactividad volvía a disparar
    // seguimientos que ya se habían cancelado.
    lastInboundAt: sql`GREATEST(COALESCE(${schema.conversation.lastInboundAt}, ${timestampParam}), ${timestampParam})`,
    lastMessageAt: sql`GREATEST(COALESCE(${schema.conversation.lastMessageAt}, ${timestampParam}), ${timestampParam})`,
    updatedAt: new Date(),
  });

  // El mensaje y su aviso de "sin leer" se guardan juntos o no se guarda
  // ninguno: si el proceso se reiniciaba entre los dos, el mensaje quedaba en
  // la base sin que nadie supiera que había llegado.
  await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(schema.message)
      .values({
        id: msgId,
        organizationId,
        conversationId: conversation.id,
        waMessageId: input.waMessageId,
        direction: "in",
        type: input.type,
        text: input.text,
        status: "delivered",
        waTimestamp,
      })
      .onConflictDoNothing({ target: [schema.message.waMessageId] })
      .returning({ id: schema.message.id });
    if (!inserted) return;
    await tx
      .update(schema.conversation)
      .set({ ...windowPatch(), unreadCount: sql`${schema.conversation.unreadCount} + 1` })
      .where(eq(schema.conversation.id, conversation.id));
  });
  const [message] = await db
    .select()
    .from(schema.message)
    .where(eq(schema.message.waMessageId, input.waMessageId))
    .limit(1);
  if (
    !message ||
    message.organizationId !== organizationId ||
    message.conversationId !== conversation.id
  ) return null;
  const isDuplicate = message.id !== msgId;

  let asset = input.media && !message.mediaAssetId
    ? await attachMediaAsset(organizationId, message.id, input.media)
    : null;
  if (!asset && message.mediaAssetId) {
    const [existingAsset] = await db
      .select()
      .from(schema.mediaAsset)
      .where(eq(schema.mediaAsset.id, message.mediaAssetId))
      .limit(1);
    asset = existingAsset ?? null;
  }

  // B4: una nota de voz se transcribe en su propia cola: descargarla y
  // esperar al proveedor aquí detenía los mensajes de todos los demás. El turno
  // del agente espera a que termine (ver `hasPendingVoice` en ai/queue).
  let automationText = input.text?.trim() || asset?.caption?.trim() || "";
  const queueVoice = asset?.kind === "audio" && isTranscriptionEnabled();
  if (asset && asset.fetchStatus === "pending" && !queueVoice) {
    asset = await ensureAssetAvailable(organizationId, asset.id) ?? asset;
  }
  if (asset?.kind === "audio") {
    if (asset.transcript) {
      automationText = spokenText(message.text);
    } else if (queueVoice) {
      await enqueueVoiceTranscription({
        organizationId,
        conversationId: conversation.id,
        messageId: message.id,
        assetId: asset.id,
        autoReply: !tooOldToAnswer,
      });
    } else if (!message.text) {
      const marker = asset.caption ? `${VOICE_MARKER.unheard}\n${asset.caption}` : VOICE_MARKER.unheard;
      await db.update(schema.message)
        .set({ text: marker })
        .where(eq(schema.message.id, message.id));
    }
  } else if (asset && !message.text) {
    const marker = asset.caption ? `[Adjunto: ${asset.kind}]\n${asset.caption}` : `[Adjunto: ${asset.kind}]`;
    await db.update(schema.message)
      .set({ text: marker })
      .where(eq(schema.message.id, message.id));
  }
  if (asset) {
    const [updatedAsset] = await db.select().from(schema.mediaAsset).where(eq(schema.mediaAsset.id, asset.id)).limit(1);
    asset = updatedAsset ?? asset;
  }

  // Una reentrega repara la ventana, sin volver a sumar "sin leer".
  if (isDuplicate) {
    await db
      .update(schema.conversation)
      .set(windowPatch())
      .where(eq(schema.conversation.id, conversation.id));
  }

  // El número que el cliente escribe en el chat es lo único que hace
  // contactable a un prospecto de Instagram, Messenger o TikTok (sus webhooks
  // no traen teléfono) y a los de WhatsApp que entran por BSUID. Se guarda solo
  // si el contacto todavía no tiene ninguno. Tampoco puede frenar la ingesta.
  try {
    const capturado = await captureContactPhoneFromText({
      organizationId,
      contactId: contact.id,
      existingPhone: contact.phone,
      text: input.text,
    });
    if (capturado) contact.phone = capturado;
  } catch (err) {
    console.error(`[prospectos] no se pudo capturar el teléfono del contacto ${contact.id}:`, err);
  }

  // Si el pipeline tiene un problema, el mensaje entrante debe seguir hasta el
  // agente y la bandeja: no se pierde la respuesta del CRM por una side effect.
  try {
    await onLeadActivity(organizationId, contact.id, waTimestamp);
  } catch (err) {
    console.error(`[pipeline] no se pudo registrar actividad del contacto ${contact.id}:`, err);
  }

  // Solo quien escribe por primera vez; nunca lanza.
  if (isNew) await distributeContact(organizationId, contact.id, "chats");

  // La ventana se acaba de reabrir: los envíos programados que esperaban al
  // cliente pueden salir ya, dentro de la nueva ventana.
  if (!isDuplicate) {
    try {
      await requeueWaitingBroadcasts(organizationId, conversation.id);
    } catch (err) {
      console.error(`[broadcasts] no se pudieron reencolar los envíos en espera de ${conversation.id}:`, err);
    }
  }

  if (!isDuplicate) {
    publish(organizationId, {
      type: "message.new",
      data: {
        conversationId: conversation.id,
        message: serializeMessage(message, asset),
      },
    });
  }
  publish(organizationId, {
    type: "conversation.updated",
    data: { conversation: { id: conversation.id } },
  });

  if (!isDuplicate) {
    notifySoon(organizationId, "conversation.message");
    publishWebhook(organizationId, "message.inbound", {
      conversationId: conversation.id,
      contactId: contact.id,
      messageId: message.id,
    });
  }

  if (!isDuplicate && automationText && !tooOldToAnswer) {
    void import("@/server/automation-flows/service")
      .then(({ runFlowsForMessage }) => runFlowsForMessage({
        organizationId,
        conversationId: conversation.id,
        contactId: contact.id,
        text: automationText,
      }))
      .catch((err) => console.error("[automation-flows] falló la evaluación del mensaje:", err));
  }

  if (!input.suppressAi && !tooOldToAnswer) {
    if (!isDuplicate) {
      await maybeRunAgentTurn(conversation.id);
    } else {
      const [reply] = await db
        .select({ id: schema.message.id })
        .from(schema.message)
        .where(
          and(
            eq(schema.message.conversationId, conversation.id),
            eq(schema.message.direction, "out"),
            ne(schema.message.status, "failed"),
            gte(schema.message.createdAt, message.createdAt)
          )
        )
        .limit(1);
      if (!reply) await maybeRunAgentTurn(conversation.id);
    }
  }

  return { conversationId: conversation.id, messageId: message.id };
}

function toDate(timestamp: string): Date {
  const n = Number(timestamp);
  if (Number.isFinite(n) && n > 0) return new Date(n * 1000);
  return new Date();
}

/**
 * Enlace a la publicación. Instagram y TikTok no permiten reconstruirlo desde
 * el id: solo se usa el que la API guardó en `raw`. Facebook sí, porque el id
 * es `{página}_{post}`.
 */
function commentPostUrl(
  platform: "instagram" | "messenger" | "tiktok",
  postExternalId: string,
  raw: unknown
): string | null {
  const stored =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as { postUrl?: unknown }).postUrl
      : null;
  if (typeof stored === "string" && /^https?:\/\//i.test(stored)) return stored;
  if (platform === "messenger") {
    const [pageId, postId] = postExternalId.split("_");
    if (pageId && postId) return `https://www.facebook.com/${pageId}/posts/${postId}`;
  }
  return null;
}

function serializeComment(
  c: typeof schema.socialComment.$inferSelect
): MessageCommentDto | null {
  if (c.platform !== "instagram" && c.platform !== "messenger" && c.platform !== "tiktok") {
    return null;
  }
  return {
    platform: c.platform,
    externalCommentId: c.externalCommentId,
    postExternalId: c.postExternalId,
    postCaption: c.postCaption,
    authorName: c.authorName,
    parentExternalId: c.parentExternalId,
    postUrl: commentPostUrl(c.platform, c.postExternalId, c.raw),
  };
}

function transcriptionState(status: string): MessageMediaDto["transcription"] {
  if (status === "pending") return "processing";
  return status === "completed" || status === "uncertain" || status === "no_speech" || status === "failed"
    ? status
    : "none";
}

export function serializeMessage(
  m: typeof schema.message.$inferSelect,
  media: typeof schema.mediaAsset.$inferSelect | null = null,
  comment: typeof schema.socialComment.$inferSelect | null = null,
  scheduled = false
) {
  return {
    id: m.id,
    conversationId: m.conversationId,
    direction: m.direction,
    type: m.type,
    text: m.text,
    status: m.status as MessageDto["status"],
    /** Motivo del fallo, ya traducido a algo accionable (`describeSendError`). */
    error: m.error,
    aiGenerated: m.aiGenerated,
    scheduled,
    origin: m.origin as MessageDto["origin"],
    media: media
      ? {
          assetId: media.id,
          kind: media.kind as MessageMediaDto["kind"],
          mimeType: media.mimeType,
          fileName: media.fileName,
          fileSize: media.fileSize,
          caption: media.caption,
          transcript: media.transcript,
          transcription: transcriptionState(media.transcriptionStatus),
          fetchStatus: media.fetchStatus as MessageMediaDto["fetchStatus"],
          payload: media.payload,
        }
      : null,
    comment: comment && m.direction === "in" ? serializeComment(comment) : null,
    createdAt: (m.waTimestamp ?? m.createdAt).toISOString(),
  };
}

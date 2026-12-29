import { providerFetch } from "@/server/providers/fetch";
import { createHmac, timingSafeEqual } from "node:crypto";
import { MetaApiError } from "@/lib/meta/client";
import { safeDiagnosticText } from "@/server/diagnostics/redact";

/**
 * 017 — Transporte de Zernio, compartido por los canales que lo usan.
 *
 * Zernio es una API unificada: UNA cuenta y UNA llave entregan los mensajes de
 * todas las plataformas conectadas (Instagram, Facebook/Messenger, X…) por el
 * mismo webhook, y se responde por el mismo endpoint de conversaciones. Lo que
 * distingue el canal es `account.platform`, y lo que enruta a la organización
 * es `account.id`.
 *
 * Esto vive aparte de cada canal a propósito: la verificación de la firma es
 * un control de seguridad, y dos implementaciones del mismo control son dos
 * sitios donde equivocarse. El canal decide QUÉ plataforma acepta; este módulo
 * resuelve CÓMO se habla con Zernio.
 */

export const ZERNIO_BASE = process.env.ZERNIO_BASE_URL ?? "https://zernio.com/api/v1";

/** Cabeceras con las que Zernio firma sus entregas (la segunda es heredada). */
const SIGNATURE_HEADERS = ["x-zernio-signature", "x-late-signature"] as const;

export function zernioSignatureFrom(headers: Headers): string | null {
  for (const h of SIGNATURE_HEADERS) {
    const value = headers.get(h);
    if (value) return value;
  }
  return null;
}

/**
 * Firma de Zernio: HMAC-SHA256 en hex del cuerpo CRUDO, con el secreto de esa
 * cuenta. Sin secreto configurado la capa queda desactivada y protege solo el
 * segmento secreto de la URL: exigir firma donde el proveedor no la envía
 * descarta mensajes reales. Con secreto, la firma es OBLIGATORIA — aceptar un
 * evento sin cabecera dejaría el webhook abierto a quien conozca la URL.
 */
export function isValidZernioSignature(
  rawBody: string,
  signature: string | null,
  secret: string | null
): boolean {
  if (!secret) return true;
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature.replace(/^sha256=/i, "").trim().toLowerCase(), "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** El evento de Zernio, en lo que a Zorro Tech le importa. */
export type ZernioEvent = {
  id?: string;
  event?: string;
  message?: {
    /**
     * Id de Zernio, NO el de la plataforma (ese viene en
     * `platformMessageId`). Es el que dedupe: se mantiene entre reentregas
     * del mismo mensaje, que es justo lo que hay que colapsar.
     */
    id?: string;
    platformMessageId?: string;
    /**
     * Identificador OPACO del hilo. La propia API dice «format not to be
     * assumed»: su endpoint de respuesta lo acepta verbatim, ya venga del
     * listado o de aquí. No se parsea ni se compara con el de la plataforma.
     */
    conversationId?: string;
    direction?: string;
    text?: string | null;
    /** Cuándo lo mandó la persona, ISO-8601. Ver `zernioSentAtSeconds`. */
    sentAt?: string;
    attachments?: { type?: string; url?: string }[];
    sender?: { id?: string; name?: string | null; username?: string | null };
  };
  account?: { id?: string; platform?: string };
  /** El anuncio que trajo el mensaje: `ad` es el resumen de Zernio, `referral` el objeto de Meta tal cual. */
  metadata?: { ad?: unknown; referral?: unknown } | null;
};

/**
 * Hora del mensaje en segundos, la que trae el evento y no la de llegada.
 *
 * Importa porque `lastInboundAt` es lo que abre la ventana de 24 h: sellar con
 * la hora de ingesta haría que una reentrega tardía —Zernio reintenta con
 * backoff de hasta 24 h, y su panel permite reenviar a mano— pareciera un
 * mensaje recién llegado, y el CRM ofrecería escribir libre por una ventana
 * que en realidad ya se cerró. El envío lo rechazaría la plataforma, y el
 * operador no tendría forma de entender por qué.
 *
 * Sin `sentAt` utilizable se cae a la hora actual: es lo que había antes y
 * nunca es peor.
 */
export function zernioSentAtSeconds(sentAt: string | undefined): string {
  const ms = sentAt ? Date.parse(sentAt) : NaN;
  return String(Math.floor((Number.isFinite(ms) ? ms : Date.now()) / 1000));
}

/** Lee el cuerpo crudo como evento de Zernio; null si no lo es. */
export function parseZernioEvent(rawBody: string): ZernioEvent | null {
  try {
    const parsed = JSON.parse(rawBody) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const evt = parsed as ZernioEvent;
    // Un payload de Meta trae `object`; uno de Zernio trae `account`. Sin
    // `account` no hay a quién enrutar, así que no es un evento utilizable.
    return evt.account ? evt : null;
  } catch {
    return null;
  }
}

/** `true` si el cuerpo es un webhook de Meta (y por tanto NO de Zernio). */
export function looksLikeMetaPayload(payload: unknown, object: string): boolean {
  return (
    typeof payload === "object" &&
    payload !== null &&
    (payload as { object?: string }).object === object
  );
}

export type ZernioSendResult = { platformMessageId: string };

/**
 * Responde en una conversación de Zernio.
 *
 * `accountId` va en el cuerpo aunque la conversación ya lo implique (lo exige
 * la API). `Idempotency-Key` evita que un reintento mande el mensaje dos
 * veces: la llave natural es el id que Zorro Tech ya generó para ese envío.
 */
export async function sendZernioMessage(input: {
  token: string;
  accountId: string | null;
  conversationId: string | null;
  text: string;
  /** Adjunta una imagen alojada en una URL pública, para canales que la admiten. */
  attachmentUrl?: string;
  attachmentType?: "image" | "video" | "audio" | "file";
  /** Fuera de la ventana de 24 h, la única etiqueta admitida. */
  humanAgentTag?: boolean;
  idempotencyKey?: string;
}): Promise<ZernioSendResult> {
  if (!input.conversationId) {
    throw new MetaApiError(
      "La conversación no tiene referencia de hilo en Zernio",
      { status: 400 }
    );
  }

  const body: Record<string, unknown> = {
    accountId: input.accountId,
    ...(input.attachmentUrl
      ? {
          attachmentUrl: input.attachmentUrl,
          attachmentType: input.attachmentType ?? "image",
        }
      : { message: input.text }),
  };
  if (input.humanAgentTag) {
    body.messagingType = "MESSAGE_TAG";
    body.messageTag = "HUMAN_AGENT";
  }

  const res = await zernioFetch(
    `/inbox/conversations/${encodeURIComponent(input.conversationId)}/messages`,
    {
      method: "POST",
      token: input.token,
      body,
      ...(input.idempotencyKey
        ? { headers: { "Idempotency-Key": input.idempotencyKey } }
        : {}),
    }
  );

  const id =
    (res as { message?: { id?: string }; id?: string }).message?.id ??
    (res as { id?: string }).id ??
    `zernio_${Date.now()}`;
  return { platformMessageId: String(id) };
}

/** Comprueba que la llave sirve (se usa antes de guardar una conexión). */
export async function verifyZernioToken(token: string): Promise<void> {
  await zernioFetch("/inbox/conversations?limit=1", { token });
}

/**
 * Traduce los fallos de Zernio al MetaApiError que el resto del CRM ya sabe
 * interpretar — incluido `isAuthError`, que distingue una llave muerta de un
 * hipo transitorio y costó un incidente aprender.
 */
export async function zernioFetch(
  path: string,
  opts: {
    method?: "GET" | "POST" | "PUT" | "DELETE";
    token: string;
    body?: unknown;
    /**
     * Envío multipart (adjuntos binarios). Zernio usa el nombre del archivo
     * subido; con `attachmentName` en JSON WhatsApp mostraba un nombre
     * generado. No se fija Content-Type: lo calcula fetch con el boundary.
     */
    formData?: FormData;
    headers?: Record<string, string>;
  }
): Promise<unknown> {
  let res: Response;
  try {
    res = await providerFetch("zernio", `${ZERNIO_BASE}${path}`, {
      method: opts.method ?? "GET",
      headers: {
        Authorization: `Bearer ${opts.token}`,
        ...(opts.body !== undefined && !opts.formData ? { "Content-Type": "application/json" } : {}),
        ...(opts.headers ?? {}),
      },
      body: opts.formData ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      signal: AbortSignal.timeout(20000),
    });
  } catch (cause) {
    throw new MetaApiError("No se pudo contactar la API de Zernio", {
      status: 0,
      details: cause,
    });
  }

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // respuesta no-JSON: se conserva el texto crudo en los detalles
  }

  if (!res.ok) {
    const err = json as {
      error?: { message?: string } | string;
      type?: string;
      code?: string;
      param?: string;
      platform?: string;
      platformError?: unknown;
    } | null;
    const rawMessage = typeof err?.error === "string"
      ? err.error
      : (err?.error?.message ?? `HTTP ${res.status}`);
    const message = safeDiagnosticText(rawMessage, 600);
    const safePlatformError = err?.platformError
      ? safeDiagnosticText(JSON.stringify(err.platformError), 900)
      : undefined;
    throw new MetaApiError(message, {
      status: res.status,
      type: err?.type ?? null,
      details: {
        status: res.status,
        type: err?.type ?? null,
        code: err?.code ?? null,
        param: err?.param ?? null,
        platform: err?.platform ?? null,
        ...(safePlatformError ? { platformError: safePlatformError } : {}),
        requestId: res.headers.get("x-request-id"),
      },
    });
  }
  return json;
}

/** Upload binary media using Zernio's documented direct-upload endpoint. */
export async function zernioUploadMediaDirect(input: {
  token: string;
  data: Buffer;
  fileName: string;
  mimeType: string;
}): Promise<{ url: string; filename: string; contentType: string; size: number }> {
  if (!input.fileName.trim()) throw new MetaApiError("Falta el nombre del archivo", { status: 400 });
  if (!input.mimeType.trim() || input.mimeType === "application/octet-stream") {
    throw new MetaApiError("Zernio requiere el tipo MIME real del adjunto", { status: 415 });
  }

  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(input.data)], { type: input.mimeType }), input.fileName);
  form.set("contentType", input.mimeType);

  let response: Response;
  try {
    response = await providerFetch("zernio", `${ZERNIO_BASE}/media/upload-direct`, {
      method: "POST",
      headers: { Authorization: `Bearer ${input.token}` },
      body: form,
      signal: AbortSignal.timeout(60000),
    });
  } catch (cause) {
    throw new MetaApiError("No se pudo subir el adjunto a Zernio", { status: 0, details: cause });
  }

  const text = await response.text();
  let payload: Record<string, unknown> | null = null;
  try { payload = text ? JSON.parse(text) as Record<string, unknown> : null; } catch { /* el envelope abajo reporta el status */ }
  if (!response.ok) {
    const rawMessage = typeof payload?.error === "string" ? payload.error : `Zernio rechazó la subida (HTTP ${response.status})`;
    throw new MetaApiError(safeDiagnosticText(rawMessage, 600), {
      status: response.status,
      type: typeof payload?.type === "string" ? payload.type : null,
      details: {
        status: response.status,
        type: payload?.type ?? null,
        code: payload?.code ?? null,
        param: payload?.param ?? null,
        requestId: response.headers.get("x-request-id"),
      },
    });
  }

  const url = typeof payload?.url === "string" ? payload.url : "";
  let parsedUrl: URL;
  try { parsedUrl = new URL(url); } catch { throw new MetaApiError("Zernio no devolvió una URL válida para el adjunto", { status: 502 }); }
  if (parsedUrl.protocol !== "https:") throw new MetaApiError("Zernio devolvió una URL de adjunto no segura", { status: 502 });

  return {
    url: parsedUrl.toString(),
    filename: typeof payload?.filename === "string" ? safeDiagnosticText(payload.filename, 255) : input.fileName,
    contentType: typeof payload?.contentType === "string" ? payload.contentType : input.mimeType,
    size: typeof payload?.size === "number" && Number.isFinite(payload.size) ? payload.size : input.data.byteLength,
  };
}

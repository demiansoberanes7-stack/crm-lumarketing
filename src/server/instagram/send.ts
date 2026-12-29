import { providerFetch } from "@/server/providers/fetch";
import { MetaApiError } from "@/lib/meta/client";
import type { InstagramCredentials } from "@/server/instagram/credentials";
import { sendZernioMessage, zernioUploadMediaDirect } from "@/server/zernio";

/**
 * 014 — Frontera de salida del canal de Instagram (Constitución II: todo
 * request a una plataforma pasa por un único módulo).
 *
 * Dos transportes, misma firma: Zernio (API unificada) y Meta directo
 * (graph.instagram.com). Ambos devuelven el id del mensaje en la plataforma.
 */

const IG_GRAPH_BASE =
  process.env.IG_GRAPH_BASE_URL ?? "https://graph.instagram.com";
const IG_GRAPH_VERSION = process.env.META_GRAPH_API_VERSION ?? "v25.0";

/** Instagram corta el texto en 1000 BYTES (no caracteres): con acentos y
 * emojis el margen real es menor de lo que aparenta. */
export const IG_TEXT_MAX_BYTES = 1000;

export function fitsInstagramText(text: string): boolean {
  return Buffer.byteLength(text, "utf8") <= IG_TEXT_MAX_BYTES;
}

export type InstagramSendResult = { platformMessageId: string };

/**
 * Envía texto por el transporte que corresponda.
 *
 * `recipient` es el IGSID (sin el prefijo `ig:`); `threadRef` es el
 * conversationId opaco de Zernio, que solo hace falta en ese transporte.
 */
export async function sendInstagramText(input: {
  credentials: InstagramCredentials;
  recipient: string;
  threadRef: string | null;
  text: string;
  /** Fuera de la ventana de 24 h Instagram solo admite HUMAN_AGENT. */
  humanAgentTag?: boolean;
  /** Id del mensaje en Zorro Tech: llave natural de idempotencia en Zernio. */
  idempotencyKey?: string;
}): Promise<InstagramSendResult> {
  return input.credentials.source === "zernio"
    ? sendViaZernio(input)
    : sendViaMeta(input);
}

/** Envía una imagen pública como adjunto real, nunca como URL de texto. */
export async function sendInstagramImage(input: {
  credentials: InstagramCredentials;
  recipient: string;
  threadRef: string | null;
  imageUrl: string;
  humanAgentTag?: boolean;
  idempotencyKey?: string;
}): Promise<InstagramSendResult> {
  return input.credentials.source === "zernio"
    ? sendZernioMessage({
        token: input.credentials.token,
        accountId: input.credentials.accountRef,
        conversationId: input.threadRef,
        text: "",
        attachmentUrl: input.imageUrl,
        attachmentType: "image",
        humanAgentTag: input.humanAgentTag,
        idempotencyKey: input.idempotencyKey,
      })
    : sendImageViaMeta(input);
}

/**
 * Envía una nota de voz. Solo por Zernio: Meta pide una dirección pública del
 * archivo y los adjuntos del CRM son privados.
 */
export async function sendInstagramAudio(input: {
  credentials: InstagramCredentials;
  threadRef: string | null;
  data: Buffer;
  mimeType: string;
  fileName: string;
  humanAgentTag?: boolean;
  idempotencyKey?: string;
}): Promise<InstagramSendResult> {
  const uploaded = await zernioUploadMediaDirect({
    token: input.credentials.token,
    data: input.data,
    fileName: input.fileName,
    mimeType: input.mimeType,
  });
  return sendZernioMessage({
    token: input.credentials.token,
    accountId: input.credentials.accountRef,
    conversationId: input.threadRef,
    text: "",
    attachmentUrl: uploaded.url,
    attachmentType: "audio",
    humanAgentTag: input.humanAgentTag,
    idempotencyKey: input.idempotencyKey,
  });
}

async function sendImageViaMeta(input: {
  credentials: InstagramCredentials;
  recipient: string;
  imageUrl: string;
  humanAgentTag?: boolean;
}): Promise<InstagramSendResult> {
  const body: Record<string, unknown> = {
    recipient: { id: input.recipient },
    message: {
      attachment: {
        type: "image",
        payload: { url: input.imageUrl, is_reusable: true },
      },
    },
  };
  if (input.humanAgentTag) {
    body.messaging_type = "MESSAGE_TAG";
    body.tag = "HUMAN_AGENT";
  }

  const res = await fetchJson(
    `${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${input.credentials.igUserId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.credentials.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );
  const id = (res as { message_id?: string }).message_id ?? `ig_${Date.now()}`;
  return { platformMessageId: String(id) };
}

async function sendViaZernio(input: {
  credentials: InstagramCredentials;
  recipient: string;
  threadRef: string | null;
  text: string;
  humanAgentTag?: boolean;
  idempotencyKey?: string;
}): Promise<InstagramSendResult> {
  return sendZernioMessage({
    token: input.credentials.token,
    accountId: input.credentials.accountRef,
    conversationId: input.threadRef,
    text: input.text,
    humanAgentTag: input.humanAgentTag,
    idempotencyKey: input.idempotencyKey,
  });
}

async function sendViaMeta(input: {
  credentials: InstagramCredentials;
  recipient: string;
  text: string;
  humanAgentTag?: boolean;
}): Promise<InstagramSendResult> {
  const { credentials } = input;
  const body: Record<string, unknown> = {
    recipient: { id: input.recipient },
    message: { text: input.text },
  };
  if (input.humanAgentTag) {
    body.messaging_type = "MESSAGE_TAG";
    body.tag = "HUMAN_AGENT";
  }

  // El host es graph.instagram.com, NO graph.facebook.com: es el error mas
  // comun de esta integracion y devuelve un fallo de permisos que despista.
  const res = await fetchJson(
    `${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${credentials.igUserId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );

  const id = (res as { message_id?: string }).message_id ?? `ig_${Date.now()}`;
  return { platformMessageId: String(id) };
}

/**
 * Traduce los fallos de ambas plataformas al MetaApiError que el resto del
 * CRM ya sabe interpretar (incluido `isAuthError`, que distingue token muerto
 * de hipo transitorio y costó un incidente aprender).
 */
async function fetchJson(
  url: string,
  init: RequestInit
): Promise<unknown> {
  let res: Response;
  try {
    res = await providerFetch("instagram", url, { ...init, signal: init.signal ?? AbortSignal.timeout(30_000) });
  } catch (cause) {
    throw new MetaApiError("No se pudo contactar la API de Instagram", {
      status: 0,
      details: cause,
    });
  }

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // respuesta no-JSON: se conserva el texto crudo
  }

  if (!res.ok) {
    const err = json as
      | { error?: { message?: string; code?: number } | string }
      | null;
    const message =
      typeof err?.error === "string"
        ? err.error
        : err?.error?.message ?? `HTTP ${res.status}`;
    const code = typeof err?.error === "object" ? err.error?.code ?? null : null;
    throw new MetaApiError(message, {
      status: res.status,
      code,
      details: json ?? text,
    });
  }
  return json;
}

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { z } from "zod";
import { getInstagramCredentialsByOrg } from "@/server/instagram/credentials";
import { getMessengerCredentialsByOrg } from "@/server/messenger/credentials";
import { privateAddress } from "@/server/net/address";
import { ZERNIO_BASE, zernioFetch, type ZernioEvent } from "@/server/zernio";

/** Tope de audio de Instagram y Messenger, el mayor de los tres canales. */
export const MAX_INBOX_AUDIO_BYTES = 25 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 3;

export const ZERNIO_INBOX_PROVIDER = "zernio_inbox";

const refSchema = z.object({
  channel: z.enum(["instagram", "messenger"]),
  conversationId: z.string().min(1),
  messageId: z.string().min(1),
  index: z.number().int().min(0),
});
export type ZernioInboxRef = z.infer<typeof refSchema>;

/**
 * Referencia del primer audio de un mensaje de Zernio. No se guarda la URL del
 * evento: caduca, y viene de fuera. Con estos identificadores Zernio entrega
 * una vigente cuando se necesita.
 */
export function zernioAudioRef(
  channel: ZernioInboxRef["channel"],
  message: ZernioEvent["message"]
): ZernioInboxRef | null {
  const index = message?.attachments?.findIndex((item) => item.type === "audio") ?? -1;
  if (index < 0 || !message?.conversationId || !message.platformMessageId) return null;
  return { channel, conversationId: message.conversationId, messageId: message.platformMessageId, index };
}

/** Media de una nota de voz de Instagram o Messenger; null si el mensaje no trae audio. */
export function zernioAudioMedia(
  channel: ZernioInboxRef["channel"],
  accountId: string,
  message: ZernioEvent["message"]
) {
  const ref = zernioAudioRef(channel, message);
  if (!ref) return null;
  return {
    kind: "audio" as const,
    waMediaId: null,
    mimeType: null,
    fileName: null,
    caption: null,
    payload: null,
    fetchStatus: "pending" as const,
    inboxRef: { accountId, ref },
  };
}

/** Solo HTTPS a direcciones públicas; la única excepción es la propia API. */
async function assertPublicUrl(url: URL): Promise<void> {
  if (url.origin === new URL(ZERNIO_BASE).origin) return;
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("La dirección del audio no es segura");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addresses.length || addresses.some(({ address }) => privateAddress(address))) {
    throw new Error("La dirección del audio apunta a una red privada");
  }
}

export async function readLimited(res: Response, maxBytes: number): Promise<Buffer> {
  if (!res.body) throw new Error("El audio llegó vacío");
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("El audio excede el límite de tamaño");
    }
    chunks.push(value);
  }
  if (size === 0) throw new Error("El audio llegó vacío");
  return Buffer.concat(chunks);
}

/** Descarga sin credenciales: la llave de Zernio nunca viaja a la red social. */
export async function downloadPublicMedia(
  value: string,
  maxBytes = MAX_INBOX_AUDIO_BYTES
): Promise<{ data: Buffer; mimeType: string | null }> {
  const signal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
  let url = new URL(value);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicUrl(url);
    const res = await fetch(url, { redirect: "manual", signal });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, url);
      continue;
    }
    if (!res.ok) throw new Error(`La descarga devolvió ${res.status}`);
    return { data: await readLimited(res, maxBytes), mimeType: res.headers.get("content-type") };
  }
  throw new Error("El audio redirige demasiadas veces");
}

export async function downloadZernioInboxAudio(
  organizationId: string,
  accountId: string | null,
  rawRef: string | null
): Promise<{ data: Buffer; mimeType: string | null }> {
  const ref = refSchema.parse(JSON.parse(rawRef ?? "null"));
  const creds = ref.channel === "instagram"
    ? await getInstagramCredentialsByOrg(organizationId)
    : await getMessengerCredentialsByOrg(organizationId);
  if (!accountId || creds?.source !== "zernio" || creds.accountRef !== accountId) {
    throw new Error("Reconecta la cuenta de Zernio de este audio");
  }
  const path = `/inbox/conversations/${encodeURIComponent(ref.conversationId)}`
    + `/messages/${encodeURIComponent(ref.messageId)}/attachments/${ref.index}`
    + `?accountId=${encodeURIComponent(accountId)}&format=json`;
  const body = (await zernioFetch(path, { token: creds.token })) as { url?: unknown } | null;
  if (typeof body?.url !== "string") throw new Error("Zernio no entregó la dirección del audio");
  return downloadPublicMedia(body.url);
}

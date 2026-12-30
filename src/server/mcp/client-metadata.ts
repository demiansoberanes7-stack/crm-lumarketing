import { z } from "zod";
import { outboundRequest } from "@/server/net/outbound-request";

/**
 * Client ID Metadata Document: el `client_id` es la dirección https donde la
 * aplicación publica quién es y a dónde se le puede contestar. Así se conecta
 * cualquier asistente sin darlo de alta. La dirección la escribe un extraño, por
 * eso se lee con `outboundRequest`: sin redes internas, sin redirecciones y con
 * tope de tamaño.
 */
const documentSchema = z.object({
  client_id: z.string(),
  client_name: z.string().trim().max(200).optional(),
  redirect_uris: z.array(z.string().max(2048)).min(1).max(30),
});

export type ClientMetadata = { name: string; redirectUris: string[] };

const MAX_BYTES = 32_000;
const TTL_MS = 10 * 60_000;
const MAX_CACHED = 100;
const cache = new Map<string, { at: number; value: ClientMetadata }>();

export async function fetchClientMetadata(clientId: string): Promise<ClientMetadata | null> {
  if (!URL.canParse(clientId) || clientId.length > 1024) return null;
  const url = new URL(clientId);
  if (url.protocol !== "https:" || url.username || url.password || url.hash || url.pathname === "/") return null;
  const known = cache.get(clientId);
  if (known && Date.now() - known.at < TTL_MS) return known.value;
  try {
    const response = await outboundRequest(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      trusted: false,
      timeoutMs: 5_000,
      read: "all",
      maxBytes: MAX_BYTES,
    });
    if (response.status !== 200) return null;
    const document = documentSchema.safeParse(JSON.parse(response.body.toString("utf8")));
    if (!document.success || document.data.client_id !== clientId) return null;
    const redirectUris = document.data.redirect_uris.filter(isSafeRedirectUri);
    if (redirectUris.length === 0) return null;
    // El nombre lo escribe la propia aplicación: siempre va con su dominio.
    const name = document.data.client_name ? `${document.data.client_name} (${url.hostname})` : url.hostname;
    if (cache.size >= MAX_CACHED) cache.clear();
    const value = { name, redirectUris };
    cache.set(clientId, { at: Date.now(), value });
    return value;
  } catch {
    return null;
  }
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const isLoopback = (url: URL) => url.protocol === "http:" && LOOPBACK.has(url.hostname);

/** https, el propio equipo de la persona o el esquema de una app instalada («cursor://»); nunca uno que ejecute código. */
export function isSafeRedirectUri(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "https:" || isLoopback(url)) return true;
  return /^[a-z][a-z0-9+.-]*:\/\//.test(value) && !["http:", "javascript:", "data:", "file:", "blob:", "vbscript:", "about:", "ws:", "wss:", "ftp:"].includes(url.protocol);
}

/** Igualdad exacta; una app de escritorio abre un puerto distinto cada vez (RFC 8252). */
export function redirectUriMatches(registered: string[], requested: string): boolean {
  if (!isSafeRedirectUri(requested)) return false;
  if (registered.includes(requested)) return true;
  const wanted = new URL(requested);
  if (!isLoopback(wanted)) return false;
  return registered.some((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return isLoopback(url) && url.hostname === wanted.hostname && url.pathname === wanted.pathname && url.search === wanted.search;
  });
}

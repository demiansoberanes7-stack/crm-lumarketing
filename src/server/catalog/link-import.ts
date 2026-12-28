import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { extractListing, type LinkListing } from "@/lib/catalog/link-import";
import { sniffProductImage, type SniffedImage } from "@/lib/product-images";
import { hostListed, PrivateAddressError } from "@/server/net/address";
import { outboundRequest, type OutboundResponse } from "@/server/net/outbound-request";

/**
 * Lee el anuncio de un link que pega una persona.
 *
 * El CRM se presenta con su nombre y pide la página una vez, sin cookies. Si el
 * sitio la niega, pide sesión o muestra un captcha, se dice y ahí termina: no se
 * intenta otra forma de entrar.
 */
const PAGE_BYTES = 5_000_000;
const PHOTO_BYTES = 15_000_000;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;
const MIN_PHOTO_SIDE = 240;
const USER_AGENT = "ZorroTechCRM-LinkReader/1.0";

export type LinkFailure = "invalid" | "private" | "not_found" | "blocked" | "login" | "not_html" | "too_large" | "timeout" | "unreachable" | "empty" | "bad_photo";

export class LinkImportError extends Error {
  constructor(readonly code: LinkFailure) {
    super(code);
    this.name = "LinkImportError";
  }
}

/** Solo pruebas locales: deja leer un anuncio de ejemplo en este mismo equipo. */
const trustedHost = (host: string) => process.env.NODE_ENV !== "production" && hostListed(process.env.LINK_IMPORT_TEST_HOSTS, host);

function checkedUrl(raw: string, base?: URL): URL {
  let url: URL;
  try { url = new URL(raw, base); } catch { throw new LinkImportError("invalid"); }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new LinkImportError("invalid");
  if (url.port && !trustedHost(url.hostname)) throw new LinkImportError("invalid");
  url.hash = "";
  return url;
}

function decompress(response: OutboundResponse, maxBytes: number): Buffer {
  const encoding = response.headers["content-encoding"]?.trim().toLowerCase();
  const limit = { maxOutputLength: maxBytes };
  try {
    if (encoding === "gzip" || encoding === "x-gzip") return gunzipSync(response.body, limit);
    if (encoding === "br") return brotliDecompressSync(response.body, limit);
    if (encoding === "deflate") return inflateSync(response.body, limit);
  } catch (error) {
    throw new LinkImportError((error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? "too_large" : "unreachable");
  }
  return response.body;
}

const LOGIN_PATH = /\/(?:login|log-in|signin|sign-in|iniciar-sesion|acceso|checkpoint|account-verification)(?:[/.?]|$)/i;

async function get(raw: string, accept: string, maxBytes: number): Promise<{ url: URL; response: OutboundResponse; body: Buffer }> {
  const deadline = Date.now() + TIMEOUT_MS;
  const start = checkedUrl(raw);
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let response: OutboundResponse;
    try {
      response = await outboundRequest(url, {
        method: "GET",
        headers: { Accept: accept, "Accept-Encoding": "gzip, br", "Accept-Language": "es-MX,es;q=0.9", "User-Agent": USER_AGENT },
        trusted: trustedHost(url.hostname),
        timeoutMs: Math.max(1, deadline - Date.now()),
        read: "all",
        maxBytes,
      });
    } catch (error) {
      if (error instanceof PrivateAddressError) throw new LinkImportError("private");
      if ((error as Error).name === "TimeoutError") throw new LinkImportError("timeout");
      if (/demasiado grande/.test((error as Error).message)) throw new LinkImportError("too_large");
      throw new LinkImportError((error as { code?: string }).code === "ENOTFOUND" ? "not_found" : "unreachable");
    }
    const { status } = response;
    if (status >= 300 && status < 400 && response.headers.location) {
      url = checkedUrl(response.headers.location, url);
      if (LOGIN_PATH.test(url.pathname) && !LOGIN_PATH.test(start.pathname)) throw new LinkImportError("login");
      continue;
    }
    if (status === 401) throw new LinkImportError("login");
    if (status === 404 || status === 410) throw new LinkImportError("not_found");
    if ([403, 405, 406, 429, 451, 503].includes(status)) throw new LinkImportError("blocked");
    if (status < 200 || status >= 300) throw new LinkImportError("unreachable");
    return { url, response, body: decompress(response, maxBytes) };
  }
  throw new LinkImportError("unreachable");
}

function decodeHtml(body: Buffer, contentType: string): string {
  const declared = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^<>]{0,200}charset=["']?([\w-]+)/i.exec(body.subarray(0, 4096).toString("latin1"))?.[1];
  try { return new TextDecoder(declared ?? "utf-8").decode(body); } catch { return new TextDecoder().decode(body); }
}

/** Página de «demuestra que no eres un robot» servida con un 200. */
const CHALLENGE = /<title>\s*(?:just a moment|attention required|access denied|acceso denegado|un momento|pardon our interruption|robot check)|cf-challenge|px-captcha|_incapsula_resource|geo\.captcha-delivery\.com/i;

export async function readLinkListing(raw: string): Promise<LinkListing> {
  const { url, response, body } = await get(raw, "text/html,application/xhtml+xml", PAGE_BYTES);
  if (!/^(?:text\/html|application\/xhtml\+xml)/i.test(response.contentType)) throw new LinkImportError("not_html");
  const html = decodeHtml(body, response.contentType);
  const listing = extractListing(html, url.href);
  const { name: _name, descripcion: _description, ...facts } = listing.fields;
  const useful = Object.keys(facts).length > 0 || listing.tipo !== null;
  if (!useful) {
    if (CHALLENGE.test(html)) throw new LinkImportError("blocked");
    if (/<input\b[^<>]*type=["']?password/i.test(html)) throw new LinkImportError("login");
    throw new LinkImportError("empty");
  }
  return listing;
}

export async function readLinkPhoto(raw: string): Promise<{ bytes: Buffer; image: SniffedImage }> {
  const { body } = await get(raw, "image/jpeg,image/png,image/webp", PHOTO_BYTES);
  // Manda la firma del archivo, no lo que declare el sitio.
  const image = sniffProductImage(body);
  if (!image || image.mime === "image/gif") throw new LinkImportError("bad_photo");
  if ([image.width, image.height].some((side) => side !== null && side < MIN_PHOTO_SIDE)) throw new LinkImportError("bad_photo");
  return { bytes: body, image };
}

const MESSAGES: Record<LinkFailure, string> = {
  invalid: "Ese link no es válido. Copia la dirección completa del anuncio, empezando con https://.",
  private: "Ese link apunta a una red privada y el CRM no puede abrirlo.",
  not_found: "Esa página no existe o ya quitaron el anuncio.",
  blocked: "Este sitio no permite que el CRM lea sus anuncios.",
  login: "Este sitio pide iniciar sesión para ver el anuncio y el CRM no puede leerlo.",
  not_html: "Ese link no es la página de un anuncio.",
  too_large: "La página es demasiado grande para leerla.",
  timeout: "La página tardó demasiado en responder.",
  unreachable: "No se pudo abrir la página en este momento.",
  empty: "La página abrió, pero no trae datos de una propiedad o un producto que se puedan leer.",
  bad_photo: "Ese archivo no es una foto que se pueda usar.",
};
export const linkFailureMessage = (code: LinkFailure) => MESSAGES[code];

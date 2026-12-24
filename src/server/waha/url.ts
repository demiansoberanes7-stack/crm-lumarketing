import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { hostListed, privateAddress } from "@/server/net/address";

export function wahaHostTrusted(url: URL): boolean {
  return hostListed(process.env.WAHA_TRUSTED_HOSTS, url.hostname.replace(/^\[|\]$/g, ""));
}

/** Private self-hosted WAHA is supported only for explicitly trusted deployment hosts. */
export async function validateWahaUrl(value: string): Promise<URL> {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) {
    throw new Error("Usa la URL base de WAHA, sin ruta, credenciales ni parámetros");
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (wahaHostTrusted(url)) return url;
  if (url.protocol !== "https:") throw new Error("WAHA requiere HTTPS o un host interno autorizado por el despliegue");
  const addresses = isIP(hostname) ? [{ address: hostname }] : await lookup(hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => privateAddress(address))) throw new Error("Host WAHA privado no autorizado en WAHA_TRUSTED_HOSTS");
  return url;
}

import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
import { BlockList, isIP } from "node:net";

/** Rangos que nunca son un destino público legítimo (IANA special-purpose). */
const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) blocked.addSubnet(network, prefix, "ipv4");
/**
 * En IPv6 lo público es solo 2000::/3; lo demás (loopback, ULA, link-local,
 * multicast, IPv4 envuelto y NAT64) se rechaza en bloque. Dentro de 2000::/3
 * quedan los túneles, que esconden una IPv4 cualquiera, y la documentación.
 */
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
for (const [network, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
] as const) blocked.addSubnet(network, prefix, "ipv6");

export function privateAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return blocked.check(ip, "ipv4");
  if (family === 6) return !globalV6.check(ip, "ipv6") || blocked.check(ip, "ipv6");
  return true;
}

/** Lista coma-separada de hosts propios que sí pueden vivir en la red interna. */
export function hostListed(list: string | undefined, hostname: string): boolean {
  return (list ?? "").split(",").map((host) => host.trim().toLowerCase()).filter(Boolean).includes(hostname.toLowerCase());
}

export class PrivateAddressError extends Error {
  constructor() {
    super("El destino apunta a una IP privada, de loopback o de metadatos");
    this.name = "PrivateAddressError";
  }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/**
 * Resolución que se le pasa a la conexión: comprueba las MISMAS direcciones que
 * se van a usar. Validar antes y resolver otra vez al conectar deja un hueco si
 * el DNS cambia entre las dos.
 */
export function publicLookup(hostname: string, options: LookupOptions, callback: LookupCallback): void {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, []);
    const first = addresses[0];
    if (!first || addresses.some(({ address }) => privateAddress(address))) {
      return callback(new PrivateAddressError(), []);
    }
    if (options.all) callback(null, addresses);
    else callback(null, first.address, first.family);
  });
}

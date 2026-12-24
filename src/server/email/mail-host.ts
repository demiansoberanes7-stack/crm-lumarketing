import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { hostListed, privateAddress } from "@/server/net/address";

const IMAP_PORTS = [993, 143];
const SMTP_PORTS = [465, 587, 25, 2525];

/** El servidor de correo escrito en Ajustes no se puede usar. El mensaje es para la pantalla. */
export class MailHostError extends Error {}

function trusted(host: string): boolean {
  return hostListed(process.env.MAIL_TRUSTED_HOSTS, host);
}

type MailServers = { imapHost: string; imapPort: number; smtpHost: string; smtpPort: number };

/**
 * Lo que se puede rechazar al guardar, sin preguntar al DNS: puertos que no son
 * de correo y direcciones internas. Un nombre que hoy no resuelve se deja
 * guardar; la comprobación definitiva es la de `resolveMailHost`, al conectar.
 */
export function assertMailServers(input: MailServers): void {
  for (const [label, host, port, ports] of [
    ["IMAP", input.imapHost.trim(), input.imapPort, IMAP_PORTS],
    ["SMTP", input.smtpHost.trim(), input.smtpPort, SMTP_PORTS],
  ] as const) {
    if (trusted(host)) continue;
    if (!ports.includes(port)) throw new MailHostError(`El puerto ${label} debe ser uno de estos: ${ports.join(", ")}.`);
    if (/^localhost$/i.test(host) || (isIP(host) && privateAddress(host))) {
      throw new MailHostError(`El servidor ${label} debe ser público.`);
    }
  }
}

/**
 * Dirección a la que conectarse. Se devuelve la IP ya comprobada para que la
 * conexión no vuelva a resolver el nombre; `servername` conserva el nombre para
 * validar el certificado.
 */
export async function resolveMailHost(value: string): Promise<{ host: string; servername?: string }> {
  const host = value.trim();
  if (trusted(host)) return { host };
  const refused = new MailHostError("No se pudo usar ese servidor de correo. Revisa que el nombre esté bien escrito y que sea público.");
  if (isIP(host)) {
    if (privateAddress(host)) throw refused;
    return { host };
  }
  const addresses = await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length || addresses.some(({ address }) => privateAddress(address))) throw refused;
  // Muchos servidores no tienen salida IPv6: IPv4 primero.
  const chosen = addresses.find(({ family }) => family === 4) ?? addresses[0]!;
  return { host: chosen.address, servername: host };
}

type Credentials = {
  imapHost: string; imapPort: number; imapSecure: boolean; imapUser: string; imapPassword: string;
  smtpHost: string; smtpPort: number; smtpSecure: boolean; smtpUser: string; smtpPassword: string;
};

export async function createImapClient(creds: Credentials, timeoutMs = 15_000) {
  assertMailServers(creds);
  const target = await resolveMailHost(creds.imapHost);
  const { ImapFlow } = await import("imapflow");
  return new ImapFlow({
    ...target,
    port: creds.imapPort,
    secure: creds.imapSecure,
    auth: { user: creds.imapUser, pass: creds.imapPassword },
    logger: false,
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs + 5_000,
  });
}

export async function createSmtpTransport(creds: Credentials, timeoutMs = 15_000) {
  assertMailServers(creds);
  const { host, servername } = await resolveMailHost(creds.smtpHost);
  const { createTransport } = await import("nodemailer");
  return createTransport({
    host,
    port: creds.smtpPort,
    secure: creds.smtpSecure,
    requireTLS: !creds.smtpSecure,
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs + 5_000,
    auth: { user: creds.smtpUser, pass: creds.smtpPassword },
    ...(servername ? { tls: { servername } } : {}),
  });
}

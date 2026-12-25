import { afterEach, describe, expect, it, vi } from "vitest";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("node:dns/promises", () => ({ lookup }));

import { assertMailServers, createImapClient, createSmtpTransport, resolveMailHost } from "@/server/email/mail-host";

const servers = { imapHost: "imap.gmail.com", imapPort: 993, smtpHost: "smtp.gmail.com", smtpPort: 465 };
const creds = { ...servers, imapSecure: true, imapUser: "u", imapPassword: "p", smtpSecure: true, smtpUser: "u", smtpPassword: "p" };
afterEach(() => vi.unstubAllEnvs());

describe("servidores de correo", () => {
  it("acepta los habituales y nombres que hoy no resuelven", () => {
    expect(() => assertMailServers(servers)).not.toThrow();
    expect(() => assertMailServers({ ...servers, imapHost: "imap.e2e.test", imapPort: 143, smtpPort: 587 })).not.toThrow();
  });
  it("rechaza puertos ajenos al correo y direcciones internas", () => {
    for (const change of [{ imapPort: 5432 }, { smtpPort: 80 }, { imapHost: "127.0.0.1" }, { smtpHost: "localhost" }, { smtpHost: "::1" }]) {
      expect(() => assertMailServers({ ...servers, ...change })).toThrow();
    }
  });
  it("un host autorizado por el despliegue pasa tal cual", async () => {
    vi.stubEnv("MAIL_TRUSTED_HOSTS", "mail.interno, 127.0.0.1");
    expect(() => assertMailServers({ ...servers, imapHost: "127.0.0.1", imapPort: 1993 })).not.toThrow();
    expect(await resolveMailHost("Mail.Interno")).toEqual({ host: "Mail.Interno" });
  });
  it("un nombre que apunta adentro o no existe da el mismo mensaje", async () => {
    lookup.mockResolvedValueOnce([{ address: "10.0.0.5", family: 4 }]);
    const inside = await resolveMailHost("interno.example").catch((e: Error) => e.message);
    lookup.mockRejectedValueOnce(new Error("ENOTFOUND"));
    expect(await resolveMailHost("nada.example").catch((e: Error) => e.message)).toBe(inside);
  });
  it("se conecta a la IP comprobada y valida el certificado con el nombre", async () => {
    lookup.mockResolvedValue([{ address: "2606:4700::1", family: 6 }, { address: "93.184.216.34", family: 4 }]);
    const imap = await createImapClient(creds);
    expect(imap).toMatchObject({ host: "93.184.216.34", servername: "imap.gmail.com" });
    const smtp = await createSmtpTransport(creds);
    expect(smtp.options).toMatchObject({ host: "93.184.216.34", tls: { servername: "smtp.gmail.com" } });
  });
});

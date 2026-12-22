import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("configuración directa de WhatsApp Meta", () => {
  it("mantiene Zernio y ofrece Meta en lugar de WAHA desde Conexiones", () => {
    const connections = readFileSync(new URL("../../src/components/settings/connections-client.tsx", import.meta.url), "utf8");
    expect(connections).toContain('name: "WhatsApp · Zernio"');
    expect(connections).toContain('name: "WhatsApp · Meta"');
    expect(connections).toContain('href: "/settings/whatsapp/meta"');
    expect(connections).not.toContain('name: "WhatsApp · WAHA"');
    expect(connections).toContain('key === "meta"');
  });

  it("valida la conexión con la API directa de Meta y explica la configuración del webhook", () => {
    const client = readFileSync(new URL("../../src/components/settings/whatsapp-meta-client.tsx", import.meta.url), "utf8");
    const route = readFileSync(new URL("../../src/app/api/settings/whatsapp/route.ts", import.meta.url), "utf8");
    const page = readFileSync(new URL("../../src/app/(app)/settings/whatsapp/meta/page.tsx", import.meta.url), "utf8");
    expect(client).toContain('fetch("/api/settings/whatsapp"');
    expect(client).toContain("phoneNumberId");
    expect(client).toContain("wabaId");
    expect(client).toContain("signatureWarning");
    expect(route).toContain('setWhatsappProvider(session.organizationId, "meta")');
    expect(page).toContain('session.role !== "owner"');
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/connect/auth", () => ({
  authenticateApiKey: vi.fn(async () => null),
}));

import { extractApiKey } from "@/server/lumark-connect/auth";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), "utf8");

describe("API Lumark Connect para la landing", () => {
  it("extrae la API Key de Bearer o de x-api-key", () => {
    expect(extractApiKey(new Request("http://local", {
      headers: { authorization: "Bearer lmk_live_123" },
    }))).toBe("lmk_live_123");
    expect(extractApiKey(new Request("http://local", {
      headers: { "x-api-key": "lmk_live_456" },
    }))).toBe("lmk_live_456");
    expect(extractApiKey(new Request("http://local"))).toBeNull();
  });

  it("las tres rutas usan la autenticación central y permisos de Connect", () => {
    const properties = read("src", "app", "api", "lumark-connect", "v1", "properties", "route.ts");
    const team = read("src", "app", "api", "lumark-connect", "v1", "team", "route.ts");
    const contacts = read("src", "app", "api", "lumark-connect", "v1", "contacts", "route.ts");

    expect(properties).toContain('authorizeLumarkConnect(req, "property.read")');
    expect(team).toContain('authorizeLumarkConnect(req, "advisor.read")');
    expect(contacts).toContain('authorizeLumarkConnect(req, "lead.create")');
    expect(properties).toContain("Response.json({ data: properties })");
    expect(team).toContain("Response.json({ data: members })");
    expect(contacts).toContain("privacyConsent: z.literal(true)");
    expect(contacts).toContain("findPublishableProduct");
    expect(contacts).toContain("status: 201");
  });

  it("el servicio mapea los campos que consume el proxy de la landing", () => {
    const service = read("src", "server", "lumark-connect", "service.ts");
    for (const field of ["title:", "subtitle:", "image:", "url:", "name:", "role:", "phone:", "email:", "avatar:"]) {
      expect(service).toContain(field);
    }
    expect(service).toContain('eq(schema.catalogProduct.tipo, "inmueble")');
    expect(service).toContain('ne(schema.catalogProduct.estado, "retirado")');
    expect(service).toContain('teamRoleLabel(row.role)');
    expect(service).toContain('source: "wordpress"');
    expect(service).toContain("contactRepository.searchIdentities");
    expect(service).toContain("contactRepository.updateFields");
    expect(service).toContain('contactEffects.createLead');
    expect(service).toContain('type: "wordpress.lead.request.received"');
  });
});

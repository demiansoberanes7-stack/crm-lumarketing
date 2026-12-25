import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { requestClientKey } from "@/lib/http/body";
import { isValidSignature } from "@/server/inbox/webhook";

const root = process.cwd();
const source = (path: string) => readFileSync(`${root}/${path}`, "utf8");

describe("B7: documentos de expedientes", () => {
  it("filtra por id dentro del tenant y no devuelve storagePath en all=true", () => {
    const route = source("src/app/api/expedientes/documentos/route.ts");
    expect(route).toMatch(/eq\(schema\.expedienteDocumento\.id, documentId\)/);
    expect(route).toMatch(/select\(\{[\s\S]*?id: schema\.expedienteDocumento\.id/);
    expect(route).not.toMatch(/all[\s\S]{0,500}\.select\(\)\n[\s\S]{0,200}schema\.expedienteDocumento/);
  });
});

describe("B8: borrado de cotizaciones", () => {
  it("hace el borrado y la comprobación de vínculos dentro de una transacción", () => {
    const service = source("src/server/quotes/service.ts");
    const deleteQuote = service.slice(service.indexOf("export async function deleteQuote"));
    expect(deleteQuote).toContain("getDb().transaction");
    expect(deleteQuote).toContain("schema.projectQuote");
    expect(deleteQuote).toContain("schema.serviceOrder");
    expect(deleteQuote).toContain("409");
    expect(source("src/app/api/quotes/[id]/route.ts")).toContain("err.status");
  });
});

describe("B9: firma opcional de Meta", () => {
  it("rechaza la configuración estricta sin secreto y avisa cuando está relajada", () => {
    expect(isValidSignature("{}", null, undefined, false)).toBe(true);
    expect(isValidSignature("{}", null, undefined, true)).toBe(false);
  });
});

describe("B10: proxy confiable para rate limit", () => {
  it("ignora headers de proxy por defecto", () => {
    const request = new Request("http://localhost", {
      headers: { "x-real-ip": "spoofed", "x-forwarded-for": "spoofed, proxy" },
    });
    delete process.env.TRUST_PROXY_HEADERS;
    expect(requestClientKey(request)).toBe("unknown");
  });
});

describe("B11: uploads", () => {
  it("comprueba content-length antes de formData en rutas sensibles", () => {
    for (const path of [
      "src/app/api/conversations/[id]/messages/media/route.ts",
      "src/app/api/catalog/[id]/images/route.ts",
      "src/app/api/expedientes/documentos/route.ts",
    ]) {
      const route = source(path);
      expect(route.indexOf("content-length")).toBeGreaterThanOrEqual(0);
      expect(route.indexOf("content-length")).toBeLessThan(route.indexOf("formData()"));
    }
  });
});

describe("B12-B13: Connect", () => {
  it("sale por la conexión vigilada (sin redirecciones) y limita también credenciales inválidas", () => {
    const webhooks = source("src/server/connect/webhooks.ts");
    expect(webhooks).toContain("outboundRequest(url, {");
    const route = source("src/app/api/connect/v1/integrations/route.ts");
    expect(route).toContain("checkConnectRateLimit");
    expect(source("src/server/connect/auth.ts")).toContain("checkDistributedRateLimit");
    expect(route).toContain("invalid_credentials");
  });
});

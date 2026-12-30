import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redactInput } from "@/server/mcp/audit";
import { fetchClientMetadata, isSafeRedirectUri, redirectUriMatches } from "@/server/mcp/client-metadata";
import { outboundRequest } from "@/server/net/outbound-request";
import { publicErrorMessage } from "@/server/mcp/tool-error";
import {
  MCP_DELETE_SCOPES,
  MCP_READ_SCOPES,
  actionKindEnabled,
  advertisedScopes,
  clientIsAllowed,
  isAllowedClient,
  isAllowedRedirectUri,
  normalizeScopes,
  redirectUriIsAllowed,
  scopesForRole,
  supportedScopes,
  unauthorizedChallengeResponse,
  validateRegistrationRedirectUris,
} from "@/server/mcp/oauth";

vi.mock("@/server/net/outbound-request", () => ({ outboundRequest: vi.fn() }));

const savedEnv = { ...process.env };

beforeEach(() => {
  process.env.MCP_AUTH_BASE_URL = "https://crm.example.com";
  delete process.env.APP_BASE_URL;
  delete process.env.MCP_RESOURCE_URL;
  delete process.env.MCP_OAUTH_ISSUER;
  delete process.env.MCP_WRITE_ENABLED;
  delete process.env.MCP_DELETE_ENABLED;
  delete process.env.MCP_SEND_ENABLED;
  delete process.env.MCP_ADMIN_ENABLED;
  delete process.env.MCP_DCR_ENABLED;
  delete process.env.MCP_DCR_ALLOWED_HOSTS;
  delete process.env.MCP_ALLOWED_CLIENT_IDS;
  delete process.env.MCP_ALLOWED_REDIRECT_URIS;
});

afterEach(() => {
  process.env = { ...savedEnv };
});

describe("normalizeScopes", () => {
  it("default a solo lectura cuando no se pide scope", () => {
    expect(normalizeScopes(null)).toEqual(["crm:read"]);
    expect(normalizeScopes("offline_access")).toEqual(["crm:read"]);
  });

  it("acepta scopes de lectura y deduplica", () => {
    expect(normalizeScopes("crm.contacts.read crm.contacts.read crm.metrics.read")).toEqual([
      "crm.contacts.read",
      "crm.metrics.read",
    ]);
  });

  it("rechaza scopes desconocidos", () => {
    expect(() => normalizeScopes("crm.contacts.read crm.unknown")).toThrow(/Unsupported MCP scope/);
  });

  it("rechaza escritura mientras MCP_WRITE_ENABLED no sea true", () => {
    expect(() => normalizeScopes("crm.contacts.write")).toThrow(/Unsupported MCP scope/);
    process.env.MCP_WRITE_ENABLED = "true";
    expect(normalizeScopes("crm.contacts.write")).toEqual(["crm.contacts.write"]);
  });
});

describe("isAllowedClient", () => {
  it("acepta el client_id de ChatGPT (CIMD)", () => {
    expect(isAllowedClient("https://chatgpt.com/oauth/client.json")).toBe(true);
    expect(isAllowedClient("https://chatgpt.com/oauth/abc")).toBe(true);
  });

  it("rechaza clientes no reconocidos", () => {
    expect(isAllowedClient("https://evil.example.com/oauth")).toBe(false);
    expect(isAllowedClient("")).toBe(false);
  });

  it("acepta clientes de la lista blanca por entorno", () => {
    process.env.MCP_ALLOWED_CLIENT_IDS = "mcpc_123, https://otro.example.com/cli";
    expect(isAllowedClient("mcpc_123")).toBe(true);
    expect(isAllowedClient("https://otro.example.com/cli")).toBe(true);
  });
});

describe("isAllowedRedirectUri", () => {
  it("acepta el callback estándar de ChatGPT", () => {
    expect(isAllowedRedirectUri("https://chatgpt.com/connector_platform_oauth_redirect")).toBe(true);
    expect(isAllowedRedirectUri("https://chatgpt.com/connector/oauth/xyz")).toBe(true);
  });

  it("rechaza hosts y esquemas no permitidos", () => {
    expect(isAllowedRedirectUri("https://evil.example.com/cb")).toBe(false);
    expect(isAllowedRedirectUri("http://chatgpt.com/connector_platform_oauth_redirect")).toBe(false);
    expect(isAllowedRedirectUri("no-es-url")).toBe(false);
  });
});

describe("validateRegistrationRedirectUris (DCR)", () => {
  it("acepta https de chatgpt.com", () => {
    expect(
      validateRegistrationRedirectUris(["https://chatgpt.com/connector_platform_oauth_redirect"])
    ).toEqual(["https://chatgpt.com/connector_platform_oauth_redirect"]);
  });

  it("rechaza http, hosts ajenos y listas vacías", () => {
    expect(() => validateRegistrationRedirectUris([])).toThrow();
    expect(() => validateRegistrationRedirectUris(["http://chatgpt.com/cb"])).toThrow();
    expect(() => validateRegistrationRedirectUris(["https://evil.example.com/cb"])).toThrow();
    expect(() => validateRegistrationRedirectUris("no-lista")).toThrow();
  });

  it("permite hosts extra configurados por entorno", () => {
    process.env.MCP_DCR_ALLOWED_HOSTS = "chatgpt.com,miproxy.example.com";
    expect(validateRegistrationRedirectUris(["https://miproxy.example.com/cb"])).toEqual([
      "https://miproxy.example.com/cb",
    ]);
  });
});

describe("unauthorizedChallengeResponse (reto 401 MCP)", () => {
  it("devuelve 401 con WWW-Authenticate apuntando al resource metadata", () => {
    const response = unauthorizedChallengeResponse();
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe(
      'Bearer resource_metadata="https://crm.example.com/.well-known/oauth-protected-resource", scope="crm:read"'
    );
  });
});

describe("clientIsAllowed", () => {
  it("acepta CIMD sin tocar la base de datos", async () => {
    await expect(clientIsAllowed("https://chatgpt.com/oauth/client.json")).resolves.toBe(true);
    vi.mocked(outboundRequest).mockRejectedValueOnce(new Error("sin red"));
    await expect(clientIsAllowed("https://evil.example.com/x")).resolves.toBe(false);
  });
});

describe("actionKindEnabled (tiers)", () => {
  it("lectura siempre; escritura/borrado/envío/admin solo con su bandera", () => {
    expect(actionKindEnabled("read")).toBe(true);
    expect(actionKindEnabled("write")).toBe(false);
    expect(actionKindEnabled("delete")).toBe(false);
    expect(actionKindEnabled("send")).toBe(false);
    expect(actionKindEnabled("admin")).toBe(false);

    process.env.MCP_WRITE_ENABLED = "true";
    process.env.MCP_DELETE_ENABLED = "true";
    expect(actionKindEnabled("write")).toBe(true);
    expect(actionKindEnabled("delete")).toBe(true);
    expect(actionKindEnabled("send")).toBe(false);
    expect(actionKindEnabled("admin")).toBe(false);
  });
});

describe("supportedScopes por tier", () => {
  it("apagado: solo lectura (credentials del CRM nunca entran)", () => {
    expect(supportedScopes()).toEqual(["crm:read", ...MCP_READ_SCOPES]);
  });

  it("encendido: agrega los scopes de ese tier", () => {
    process.env.MCP_WRITE_ENABLED = "true";
    expect(supportedScopes()).toContain("crm.contacts.write");
    expect(supportedScopes()).not.toContain("crm.contacts.delete");

    process.env.MCP_DELETE_ENABLED = "true";
    expect(supportedScopes()).toEqual(expect.arrayContaining([...MCP_DELETE_SCOPES]));
    expect(supportedScopes()).not.toContain("crm.messages.send");

    process.env.MCP_SEND_ENABLED = "true";
    expect(supportedScopes()).toEqual(
      expect.arrayContaining(["crm.messages.send", "crm.quotes.send", "crm.email.send"])
    );
    expect(supportedScopes()).not.toContain("crm.audit.read");
  });

  it("el tier admin agrega crm.audit.read solo con MCP_ADMIN_ENABLED", () => {
    expect(supportedScopes()).not.toContain("crm.audit.read");
    expect(() => normalizeScopes("crm.audit.read")).toThrow(/Unsupported MCP scope/);

    process.env.MCP_ADMIN_ENABLED = "true";
    expect(supportedScopes()).toContain("crm.audit.read");
    expect(normalizeScopes("crm.audit.read")).toEqual(["crm.audit.read"]);
  });

  it("crm.settings.read siempre está en los scopes de lectura", () => {
    expect(MCP_READ_SCOPES).toContain("crm.settings.read");
    expect(supportedScopes()).toContain("crm.settings.read");
  });

  it("acepta el scope de borrado solo con el tier de borrado", () => {
    expect(() => normalizeScopes("crm.contacts.delete")).toThrow(/Unsupported MCP scope/);
    process.env.MCP_DELETE_ENABLED = "true";
    expect(normalizeScopes("crm.contacts.delete")).toEqual(["crm.contacts.delete"]);
  });
});

describe("permisos generales", () => {
  it("se anuncian según lo que esté encendido", () => {
    expect(advertisedScopes()).toEqual(["crm:read"]);
    process.env.MCP_WRITE_ENABLED = "true";
    process.env.MCP_SEND_ENABLED = "true";
    expect(advertisedScopes()).toEqual(["crm:read", "crm:write", "crm:send"]);
  });

  it("solo el propietario puede dar cambios y envíos", () => {
    const all = ["crm:read", "crm:write", "crm:send"];
    expect(scopesForRole(all, "owner")).toEqual(all);
    expect(scopesForRole(all, "admin")).toEqual(["crm:read"]);
    expect(scopesForRole([...all, "crm.metrics.read"], "member")).toEqual(["crm:read"]);
  });
});

describe("aplicaciones que se identifican con su propia dirección", () => {
  const answer = (id: string, body: unknown, status = 200) =>
    vi.mocked(outboundRequest).mockResolvedValueOnce({ status, contentType: "application/json", headers: {}, body: Buffer.from(typeof body === "string" ? body : JSON.stringify(body ?? id)) });

  it("acepta el documento que dice ser quien es, y solo sus direcciones de regreso", async () => {
    const id = "https://app.example.com/mcp/client.json";
    answer(id, { client_id: id, client_name: "Mi app", redirect_uris: ["https://app.example.com/cb", "http://127.0.0.1/cb"] });
    expect(await fetchClientMetadata(id)).toEqual({ name: "Mi app (app.example.com)", redirectUris: ["https://app.example.com/cb", "http://127.0.0.1/cb"] });
    expect(await redirectUriIsAllowed(id, "https://app.example.com/cb")).toBe(true);
    expect(await redirectUriIsAllowed(id, "http://127.0.0.1:53211/cb")).toBe(true);
    expect(await redirectUriIsAllowed(id, "https://evil.example.com/cb")).toBe(false);
    // Tampoco sirve la de otra aplicación permitida.
    expect(await redirectUriIsAllowed(id, "https://chatgpt.com/connector_platform_oauth_redirect")).toBe(false);
  });

  it("rechaza un documento ajeno, roto o con direcciones peligrosas", async () => {
    answer("a", { client_id: "https://otra.example.com/c.json", redirect_uris: ["https://a.mx/cb"] });
    expect(await fetchClientMetadata("https://a1.example.com/c.json")).toBeNull();
    answer("b", "<html>");
    expect(await fetchClientMetadata("https://a2.example.com/c.json")).toBeNull();
    answer("c", { client_id: "https://a3.example.com/c.json", redirect_uris: ["javascript:alert(1)"] });
    expect(await fetchClientMetadata("https://a3.example.com/c.json")).toBeNull();
    answer("d", {}, 302);
    expect(await fetchClientMetadata("https://a4.example.com/c.json")).toBeNull();
    const calls = vi.mocked(outboundRequest).mock.calls.length;
    for (const id of ["http://a.mx/c.json", "https://a.mx/", "https://u:p@a.mx/c.json", "no-es-url"]) expect(await fetchClientMetadata(id)).toBeNull();
    expect(vi.mocked(outboundRequest).mock.calls.length).toBe(calls);
    for (const [, init] of vi.mocked(outboundRequest).mock.calls) expect(init.trusted).toBe(false);
  });

  it("direcciones de regreso", () => {
    for (const ok of ["https://a.mx/cb", "http://localhost:3000/cb", "cursor://anysphere.cursor-mcp/oauth/callback"]) expect(isSafeRedirectUri(ok)).toBe(true);
    for (const bad of ["http://a.mx/cb", "javascript://x/%0aalert(1)", "data:text/html,x", "file:///etc/passwd", "https://a.mx/cb#x"]) expect(isSafeRedirectUri(bad)).toBe(false);
    expect(redirectUriMatches(["http://localhost/cb"], "http://localhost:9/otra")).toBe(false);
    expect(redirectUriMatches(["https://a.mx/cb"], "https://a.mx/cb?x=1")).toBe(false);
  });
});

describe("lo que sale y lo que se guarda", () => {
  it("la bitácora no guarda textos, nombres ni teléfonos", () => {
    const saved = JSON.stringify(redactInput({ conversation_id: "cv_1", text: "Hola Ana", limit: 5, args: { contactId: "ct_1", name: "Ana", phone: "526641234567", items: [{ name: "Casa" }] } }));
    expect(saved).toContain("cv_1");
    expect(saved).toContain("ct_1");
    for (const secret of ["Hola", "Ana", "52664", "Casa"]) expect(saved).not.toContain(secret);
  });

  it("un fallo interno no enseña SQL, rutas ni direcciones", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const query = Object.assign(new Error("Failed query: select * from contact"), { cause: new Error("x") });
    const network = Object.assign(new Error("connect ECONNREFUSED 10.0.0.5:5432"), { code: "ECONNREFUSED" });
    for (const error of [query, network, new TypeError("Cannot read /app/src/x.ts"), "texto"]) {
      expect(publicErrorMessage(error)).toBe("No se pudo completar la operación en el CRM. Inténtalo más tarde.");
    }
    expect(publicErrorMessage(new Error("El nombre es obligatorio."))).toBe("El nombre es obligatorio.");
    quiet.mockRestore();
  });
});

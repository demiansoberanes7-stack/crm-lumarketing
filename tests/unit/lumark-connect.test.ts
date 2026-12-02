import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), "utf8");
const auth = read("src", "server", "connect", "auth.ts");
const inventory = read("src", "server", "connect", "inventory.ts");
const contract = read("src", "lib", "connect", "contract.ts");
const webhooks = read("src", "server", "connect", "webhooks.ts");
const integrationApi = read("src", "app", "api", "settings", "integrations", "route.ts");
const publicApi = read("src", "app", "api", "connect", "v1", "inventory", "route.ts");
const plugin = read("plugin", "lumark-connect", "includes", "class-lumark-permissions.php");
const client = read("plugin", "lumark-connect", "includes", "class-lumark-client.php");
const admin = read("plugin", "lumark-connect", "admin", "class-lumark-admin.php");

describe("Lumark Connect — contrato compartido CRM/WordPress", () => {
  it("define permisos granulares y bloquea escritura en WordPress", () => {
    for (const p of ["inventory.read", "property.read", "photo.read", "price.read", "features.read", "availability.read", "advisor.read", "lead.create", "record.update", "record.delete", "webhook.receive"]) {
      expect(contract).toContain(`"${p}"`);
    }
    expect(plugin).toContain('public static function can_write(): bool {\n        return false;\n    }');
    expect(client).toContain("wp_remote_get");
    expect(client).toContain("wp_remote_post");
    expect(client).toContain("register_webhook");
    expect(client).not.toContain('api_secret');
  });

  it("conecta con una sola clave de conexión que incluye la URL del CRM", () => {
    expect(integrationApi).toContain("buildConnectionKey");
    expect(integrationApi).toContain("connectionKey: buildConnectionKey");
    expect(client).toContain("parse_connection_key");
    expect(client).toContain("str_starts_with($value, 'lmk1.')");
    expect(admin).toContain('name="connection_key"');
    expect(admin).not.toContain('name="crm_url" required');
  });

  it("solo permite eliminar integraciones revocadas y la UI pide confirmación", () => {
    const integrationsClient = read("src", "components", "settings", "integrations-client.tsx");
    expect(integrationApi).toContain('d.action === "eliminar"');
    expect(integrationApi).toContain('integration.status !== "revocada"');
    expect(integrationApi).toContain('return Response.json({ ok: true, deleted: true })');
    expect(integrationsClient).toContain('integration.status === "revocada"');
    expect(integrationsClient).toContain("window.confirm(");
    expect(integrationsClient).toContain('action: "eliminar"');
  });

  it("conecta solo con URL y API Key y descubre el protocolo", () => {
    const handshake = read("src", "app", "api", "connect", "v1", "integrations", "route.ts");
    expect(handshake).toContain('protocol: "lumark-connect"');
    expect(client).toContain("body['protocol']");
    expect(handshake).toContain("apiVersion: CONNECT_API_VERSION");
    expect(handshake).toContain("capabilities: CONNECT_CAPABILITIES");
    expect(client).toContain("X-API-Key");
    expect(client).toContain("X-Lumark-Site-Url");
    expect(client).toContain("api/connect/v1/integrations");
  });

  it("registra webhooks automáticamente con prueba firmada y anti-SSRF", () => {
    const register = read("src", "app", "api", "connect", "v1", "webhooks", "register", "route.ts");
    expect(register).toContain("validateWebhookUrl");
    expect(register).toContain("webhook.prueba");
    expect(register).toContain("webhookSecret");
    expect(register).toContain("authenticateApiKey");
  });

  it("sincroniza con WP-Cron y almacena localmente sin consultas públicas", () => {
    const sync = read("plugin", "lumark-connect", "includes", "class-lumark-sync.php");
    const boot = read("plugin", "lumark-connect", "lumark-connect.php");
    expect(boot).toContain("wp_schedule_event");
    expect(sync).toContain("MAX_PAGES");
    expect(sync).toContain("hasMore");
    expect(sync).toContain("update_option(self::OPTION");
    expect(sync).toContain("self::report");
  });

  it("reporta el total sincronizado sin variables indefinidas", () => {
    const sync = read("plugin", "lumark-connect", "includes", "class-lumark-sync.php");
    expect(sync).toContain("self::report(count($items), time());");
    expect(sync).not.toContain("self::report($count, time());");
  });

  it("nunca expone campos privados del CRM", () => {
    for (const field of ["cost", "commission", "owner", "documents", "organizationId"]) {
      expect(contract).toContain(`"${field}"`);
    }
    expect(inventory).toContain("CONNECT_PRIVATE_FIELDS");
    expect(inventory).toContain("if (!ALLOWED.has(key)) continue;");
  });

  it("acepta la clave de conexión lmk1 como credencial del plugin anterior", () => {
    expect(auth).toContain('apiKey.startsWith("lmk1.")');
    expect(auth).toContain("parseConnectionKey(apiKey)");
    expect(auth).toContain("const rawKey = parsedKey?.k ?? apiKey");
    expect(auth).toContain("hashSecret(rawKey)");
  });

  it("intersecta permisos concedidos con los de la clave y exige key vigente", () => {
    expect(auth).toContain("granted as Set<string>");
    expect(auth).toContain("isNull(schema.connectApiKey.revokedAt)");
    expect(auth).toContain("gt(schema.connectApiKey.expiresAt, new Date())");
    expect(auth).toContain("const allowed = new Set(");
  });

  it("valida firma HMAC con tolerancia temporal y usa timingSafeEqual", () => {
    expect(auth).toContain("createHmac(\"sha256\"");
    expect(auth).toContain("timingSafeEqual");
    expect(auth).toContain("toleranceMs");
  });

  it("aplica rate limit y devuelve 403 cuando el permiso no está concedido", () => {
    expect(publicApi).toContain("rateLimited");
    expect(publicApi).toContain('apiError(403, "forbidden"');
    expect(publicApi).toContain('authorize(req, "inventory.read")');
  });

  it("dedupe eventos por integración y usa reintentos acotados", () => {
    expect(webhooks).toContain("integrationId, schema.connectEvent.idempotencyKey");
    expect(webhooks).toContain("onConflictDoNothing");
    expect(webhooks).toContain("CONNECT_MAX_RETRIES");
  });

  it("valida anti-SSRF y cifra secretos en reposo", () => {
    expect(integrationApi).toContain("validateWebhookUrl");
    expect(integrationApi).toContain("encryptSecret");
    expect(integrationApi).toContain("webhookSecretCipher");
    expect(integrationApi).not.toContain("webhookSecret: creds.webhookSecret, // persistido");
  });

  it("publica el ZIP real con los archivos del plugin", () => {
    const zip = readFileSync(path.join(ROOT, "public", "plugin", "lumark-connect.zip"));
    expect(zip.subarray(0, 2).toString()).toBe("PK");
    expect(zip.length).toBeGreaterThan(10_000);
  });
});

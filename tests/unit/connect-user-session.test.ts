import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  CONNECT_CAPABILITIES,
  CONNECT_ENDPOINTS,
  CONNECT_USER_TOKEN_HEADER,
  CONNECT_USER_TOKEN_PREFIX,
  CONNECT_USER_TOKEN_TTL_MS,
} from "@/lib/connect/contract";
import { buildPanelKey, parsePanelKey } from "@/lib/connect/panel-key";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), "utf8");

const schema = read("src", "lib", "db", "schema.ts");
const migration = read("drizzle", "0143_connect_user_token.sql");
const userAuth = read("src", "server", "connect", "user-auth.ts");
const userTokenApi = read("src", "app", "api", "connect", "user-token", "route.ts");
const meApi = read("src", "app", "api", "connect", "v1", "me", "route.ts");
const overviewApi = read("src", "app", "api", "connect", "v1", "overview", "route.ts");
const overviewLogic = read("src", "server", "connect", "overview.ts");
const panelApi = read("src", "app", "api", "connect", "v1", "panel", "route.ts");
const panelSettingsApi = read("src", "app", "api", "settings", "wordpress-panel-crm", "route.ts");
const handshake = read("src", "app", "api", "connect", "v1", "integrations", "route.ts");
const integrationsUi = read("src", "components", "settings", "integrations-client.tsx");
const client = read("plugin", "lumark-connect", "includes", "class-lumark-client.php");
const shortcodes = read("plugin", "lumark-connect", "public", "class-lumark-shortcodes.php");
const panelClient = read("plugin", "lumark-connect", "includes", "class-wppc-client.php");
const panelShortcode = read("plugin", "lumark-connect", "public", "class-wppc-shortcodes.php");
const panelUi = read("src", "components", "settings", "wordpress-panel-crm-client.tsx");
const admin = read("plugin", "lumark-connect", "admin", "class-lumark-admin.php");
const boot = read("plugin", "lumark-connect", "lumark-connect.php");
const buildScript = read("scripts", "build-wordpress-connect-plugin.mjs");
const preview = read("public", "wordpress-connect-preview.html");
const previewJs = read("public", "wordpress-connect-preview.js");

describe("WordPress Connect — sesión individual por usuario del CRM", () => {
  it("declara token opaco, header y endpoints de descubrimiento", () => {
    expect(CONNECT_USER_TOKEN_PREFIX).toBe("lmk_u_");
    expect(CONNECT_USER_TOKEN_HEADER).toBe("X-Lumark-User-Token");
    expect(CONNECT_USER_TOKEN_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000);
    expect(CONNECT_ENDPOINTS.me).toBe("/api/connect/v1/me");
    expect(CONNECT_ENDPOINTS.overview).toBe("/api/connect/v1/overview");
    expect(CONNECT_ENDPOINTS.userToken).toBe("/api/connect/v1/user-token");
    expect(CONNECT_CAPABILITIES).toContain("user.session");
    expect(CONNECT_CAPABILITIES).toContain("user.scoped-overview");
    expect(CONNECT_ENDPOINTS.panel).toBe("/api/connect/v1/panel");
    expect(CONNECT_CAPABILITIES).toContain("panel.key-access");
    expect(handshake).toContain("apiVersion: CONNECT_API_VERSION");
    expect(handshake).toContain("capabilities: CONNECT_CAPABILITIES");
    expect(handshake).toContain("endpoints: CONNECT_ENDPOINTS");
  });

  it("guarda solo el hash del token con organization_id y expiración", () => {
    expect(schema).toContain('export const connectUserToken = pgTable(');
    expect(schema).toContain('"connect_user_token"');
    expect(schema).toContain("tokenHash: varchar(\"token_hash\", { length: 64 }).notNull().unique()");
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS "connect_user_token"');
    expect(migration).toContain('"organization_id" varchar(255) NOT NULL');
    expect(migration).toContain('"expires_at" timestamp NOT NULL');
    expect(userAuth).toContain("hashSecret(token)");
    expect(userAuth).toContain("randomBytes(32)");
    expect(userAuth).toContain("isNull(schema.connectUserToken.revokedAt)");
    expect(userAuth).toContain("gt(schema.connectUserToken.expiresAt, new Date())");
    expect(userAuth).toContain("scoped(");
  });

  it("emite el token solo tras sesión Better Auth y nunca pide contraseña a WordPress", () => {
    expect(userTokenApi).toContain("requireSession()");
    expect(userTokenApi).toContain("createConnectUserToken(");
    expect(userTokenApi).toContain("revokeConnectUserToken(");
    expect(userTokenApi).toContain("checkConnectRateLimit(req)");
    expect(userTokenApi).toContain("Response.redirect(returnUrl.toString(), 302)");
    expect(userTokenApi).not.toContain("password");
    expect(panelSettingsApi).toContain("/api/connect/v1/panel");
    expect(integrationsUi).toContain("<WordPressPanelCrmClient />");
    expect(panelSettingsApi).not.toContain("password");
    expect(preview).not.toContain('type="password"');
    expect(preview).toContain("Clave de acceso del CRM");
    expect(previewJs).toContain('token.startsWith("lmkp1.")');
  });

  it("exige API Key y token del mismo usuario e integración", () => {
    expect(userAuth).toContain("authorizeConnectUserRequest(");
    expect(userAuth).toContain('req.headers.get(CONNECT_USER_TOKEN_HEADER.toLowerCase())');
    expect(userAuth).toContain('apiError(401, "invalid_user_session"');
    expect(userAuth).toContain("user.organizationId !== auth.organizationId");
    expect(meApi).toContain("authorizeConnectUserRequest(req)");
    expect(overviewApi).toContain("authorizeConnectUserRequest(req)");
    expect(meApi).toContain("logConnectAudit(");
  });

  it("filtra el resumen por rol y oculta finanzas a asesores", () => {
    expect(overviewLogic).toContain('const advisor = user.scope === "advisor"');
    expect(overviewLogic).toContain("eq(schema.contact.assignedUserId, user.userId)");
    expect(overviewLogic).toContain("eq(schema.booking.userId, user.userId)");
    expect(overviewLogic).toContain("eq(schema.projectTask.assigneeId, user.userId)");
    expect(overviewLogic).toContain("inArray(schema.leadStageEvent.contactId, assignedContactIds ?? [])");
    expect(overviewLogic).toContain("incomeCents: advisor ? null : incomeCents");
    expect(overviewLogic).toContain("netCents: advisor ? null : incomeCents - expenseCents");
    expect(overviewLogic).toContain("scoped(");
    expect(panelApi).toContain("authenticateConnectUserToken(readKey(req))");
    expect(panelApi).toContain("getConnectOverview(user)");
  });

  it("usa una sola clave lmkp1 para inventario y panel, y conserva lmk1", () => {
    expect(client).toContain("X-Lumark-User-Token");
    expect(client).toContain("str_starts_with($value, 'lmkp1.')");
    expect(client).toContain("str_starts_with($value, 'lmk1.')");
    expect(client).toContain("'user_token_cipher'");
    expect(userAuth).toContain("const readOnlyPermissions");
    expect(userAuth).toContain("eq(schema.connectUserToken.tokenHash, hashSecret(rawKey))");
    expect(panelClient).toContain("update_user_meta($wpUserId, self::USER_META");
    expect(panelClient).toContain("self::encrypt($parsed['key'])");
    expect(panelClient).toContain("public static function connect_user(");
    expect(panelShortcode).toContain("is_user_logged_in()");
    expect(panelShortcode).toContain("add_shortcode('wppc_panel'");
    expect(panelShortcode).toContain("add_shortcode('lumark_panel'");
    expect(boot).toContain("class-wppc-client.php");
    expect(boot).toContain("class-wppc-shortcodes.php");
    expect(boot).not.toContain("Lumark_Connect_Session");
  });

  it("publica el shortcode del panel y la pestaña de acceso individual", () => {
    expect(panelShortcode).toContain("add_shortcode('lumark_panel'");
    expect(admin).toContain("'acceso' => 'Panel CRM'");
    expect(admin).toContain("private function tab_acceso(): void");
    expect(admin).toContain("[wppc_panel]");
  });

  it("incluye la clase de sesión en el ZIP distribuido", () => {
    const zip = unzipSync(new Uint8Array(readFileSync(path.join(ROOT, "public", "plugin", "lumark-connect.zip"))));
    expect(zip["lumark-connect/includes/class-wppc-client.php"]).toBeDefined();
    expect(zip["lumark-connect/public/class-wppc-shortcodes.php"]).toBeDefined();
    expect(zip["lumark-connect/assets/wppc-panel.css"]).toBeDefined();
    expect(zip["lumark-connect/lumark-connect.php"]).toBeDefined();
  });

  it("empaqueta URL de CRM y token en una clave de acceso de un solo campo", () => {
    const key = buildPanelKey("https://crm.example.test/", "lmk_u_secret");
    expect(key.startsWith("lmkp1.")).toBe(true);
    expect(parsePanelKey(key)).toEqual({ v: 1, u: "https://crm.example.test", k: "lmk_u_secret" });
    expect(parsePanelKey("lmkp1.invalid")).toBeNull();
  });

  it("incluye ambas funciones en el único plugin y shortcode panel privado por usuario", () => {
    expect(panelClient).toContain("lmkp1.");
    expect(panelClient).toContain("X-Lumark-User-Token");
    expect(panelClient).toContain("update_user_meta($wpUserId, self::USER_META");
    expect(panelClient).toContain("self::encrypt($parsed['key'])");
    expect(panelShortcode).toContain("add_shortcode('wppc_panel'");
    expect(panelShortcode).toContain("is_user_logged_in()");
    expect(buildScript).toContain('"includes/class-wppc-client.php"');
    expect(buildScript).toContain('"public/class-wppc-shortcodes.php"');
    expect(boot).toContain("Plugin Name: WordPress Panel CRM");
  });

  it("muestra una sola sección WordPress Panel CRM dentro de Ajustes → Conexiones", () => {
    const settingsNav = read("src", "components", "settings", "settings-nav.tsx");
    const nav = read("src", "config", "nav.ts");
    const page = read("src", "app", "(app)", "settings", "wordpress-panel-crm", "page.tsx");
    expect(settingsNav).toContain('label: "WordPress Panel CRM"');
    expect(settingsNav).not.toContain("PANEL_CRM_TAB");
    expect(settingsNav).toContain("tabs: [CONNECTIONS_TAB, CONNECT_TAB, ADVISOR_PORTALS_TAB, EMAIL_TAB]");
    expect(nav).toContain('href: "/settings/integrations", label: "WordPress Panel CRM"');
    expect(page).toContain('redirect("/settings/integrations")');
    expect(integrationsUi).toContain("<WordPressPanelCrmClient />");
    expect(integrationsUi).toContain("Cambiar URL");
    expect(integrationsUi).not.toContain("lumarkpropiedades.com");
    expect(panelUi).not.toContain("<Download");
  });

  it("distribuye solo un ZIP de plugin con shortcodes de inventario y panel", () => {
    const zip = unzipSync(new Uint8Array(readFileSync(path.join(ROOT, "public", "plugin", "lumark-connect.zip"))));
    expect(zip["lumark-connect/public/class-lumark-shortcodes.php"]).toBeDefined();
    expect(zip["lumark-connect/public/class-wppc-shortcodes.php"]).toBeDefined();
    expect(zip["lumark-connect/includes/class-wppc-client.php"]).toBeDefined();
    expect(existsSync(path.join(ROOT, "scripts", "build-wordpress-panel-crm-plugin.mjs"))).toBe(false);
    expect(existsSync(path.join(ROOT, "public", "plugin", "wordpress-panel-crm.zip"))).toBe(false);
  });
});

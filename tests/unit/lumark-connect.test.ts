import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CONNECT_DEFAULT_PERMISSIONS } from "@/lib/connect/contract";
import { absoluteConnectAssetUrl } from "@/lib/connect/catalog";
import { connectInventoryTypesForRules, matchesConnectPublicationRules } from "@/lib/connect/publication-rules";
import { availableForEstado } from "@/server/catalog/service";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), "utf8");
const auth = read("src", "server", "connect", "auth.ts");
const inventory = read("src", "server", "connect", "inventory.ts");
const contract = read("src", "lib", "connect", "contract.ts");
const publicationRules = read("src", "lib", "connect", "publication-rules.ts");
const webhooks = read("src", "server", "connect", "webhooks.ts");
const integrationApi = read("src", "app", "api", "settings", "integrations", "route.ts");
const publicApi = read("src", "app", "api", "connect", "v1", "inventory", "route.ts");
const plugin = read("plugin", "lumark-connect", "includes", "class-lumark-permissions.php");
const client = read("plugin", "lumark-connect", "includes", "class-lumark-client.php");
const admin = read("plugin", "lumark-connect", "admin", "class-lumark-admin.php");
const adminJs = read("plugin", "lumark-connect", "assets", "lumark-admin.js");
const adminCss = read("plugin", "lumark-connect", "assets", "lumark-admin.css");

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

  it("muestra la organización CRM propietaria de la conexión", () => {
    const handshake = read("src", "app", "api", "connect", "v1", "integrations", "route.ts");
    const integrationsClient = read("src", "components", "settings", "integrations-client.tsx");
    expect(handshake).toContain("organizationName: organizationRows[0]?.name");
    expect(handshake).toContain("businessName: businessSettings.companyName");
    expect(client).toContain("crm_organization_name");
    expect(admin).toContain("crm_organization_name");
    expect(integrationsClient).toContain("Organización de origen");
  });

  it("mantiene el tipo de inventario como campo estructural y público", () => {
    const handshake = read("src", "app", "api", "connect", "v1", "integrations", "route.ts");
    const boot = read("plugin", "lumark-connect", "lumark-connect.php");
    expect(contract).toContain('"tipo",\n  "estado"');
    expect(handshake).toContain('publicFields.add("tipo")');
    expect(inventory).toContain('base.add("tipo")');
    expect(boot).toContain("foreach (['tipo', 'galeria', 'caracteristicas', 'estado', 'disponibilidad'] as $field)");
  });

  it("diagnostica el inventario de origen antes de emitir credenciales", () => {
    expect(integrationApi).toContain("propertiesCount");
    expect(integrationApi).toContain("otherProductsCount");
    expect(integrationApi).toContain("sampleProperties");
    expect(integrationApi).toContain("catalogProducts.map");
    expect(integrationApi).toContain("publishRulesSchema");
    expect(integrationApi).toContain('eq(schema.catalogProduct.tipo, "inmueble")');
    expect(integrationApi).toContain('const LUMARK_CONNECT_PLUGIN_VERSION = "2.7.0"');
    expect(integrationApi).toContain("downloadUrl: `/plugin/lumark-connect.zip?v=${LUMARK_CONNECT_PLUGIN_VERSION}`");
  });

  it("configura tipografía Poppins para títulos y colores editables para títulos/texto", () => {
    const admin = read("plugin/lumark-connect/admin/class-lumark-admin.php");
    const render = read("plugin/lumark-connect/includes/class-lumark-render.php");
    const css = read("plugin/lumark-connect/assets/lumark-connect.css");
    const shortcodes = read("plugin/lumark-connect/public/class-lumark-shortcodes.php");
    expect(admin).toContain("Tipografía de títulos");
    expect(admin).toContain("Color de títulos");
    expect(admin).toContain("Color del texto");
    expect(render).toContain("--lm-title-font:");
    expect(render).toContain("--lm-title-color:");
    expect(render).toContain("--lm-text:");
    expect(css).toContain("var(--lm-title-font");
    expect(css).toContain("var(--lm-text");
    expect(shortcodes).toContain("fonts.googleapis.com/css2?family=Poppins");
  });

  it("muestra recámaras y baños con iconos en las tarjetas de propiedades", () => {
    const render = read("plugin", "lumark-connect", "includes", "class-lumark-render.php");
    const css = read("plugin", "lumark-connect", "assets", "lumark-connect.css");
    expect(render).toContain("private static function propertyStats(array $features): string");
    expect(render).toContain("self::propertyStats($features)");
    expect(render).toContain("__('rec.', 'lumark-connect')");
    expect(render).toContain("__('baños', 'lumark-connect')");
    expect(render).toContain("'bedrooms', 'bedroom'");
    expect(render).toContain("'bathrooms', 'bathroom'");
    expect(css).toContain(".lumark-card__property-stats svg");
  });

  it("ofrece una vista previa real adaptable desde Diseño", () => {
    const admin = read("plugin", "lumark-connect", "admin", "class-lumark-admin.php");
    const script = read("plugin", "lumark-connect", "assets", "lumark-admin.js");
    const css = read("plugin", "lumark-connect", "assets", "lumark-admin.css");
    expect(admin).toContain("data-design-color");
    expect(admin).toContain('name="font_family"');
    expect(admin).toContain("Vista previa del catálogo");
    expect(admin).toContain("data-preview-frame");
    expect(script).toContain("data-preview-device-button");
    expect(script).toContain("function updatePreview()");
    expect(css).toContain(".lumark-preview-frame");
    expect(css).toContain("data-preview-device=mobile");
  });

  it("usa el CRM como autoridad de publicación y ofrece contratos incrementales/formularios", () => {
    const contactsRoute = read("src", "app", "api", "lumark-connect", "v1", "contacts", "route.ts");
    const leadService = read("src", "server", "lumark-connect", "service.ts");
    const pluginWebhooks = read("plugin", "lumark-connect", "includes", "class-lumark-webhooks.php");
    const pluginRender = read("plugin", "lumark-connect", "includes", "class-lumark-render.php");
    const businessEvents = read("src", "lib", "events", "business", "catalog.ts");
    expect(contract).toContain('"inventory.incremental"');
    expect(contract).toContain('"leads.capture.v1"');
    expect(contract).toContain('"catalog.crm-authoritative"');
    expect(CONNECT_DEFAULT_PERMISSIONS).toContain("lead.create");
    expect(publicApi).toContain("updatedAfter");
    expect(inventory).toContain("removedIds");
    expect(contactsRoute).toContain('privacyConsent: z.literal(true)');
    expect(contactsRoute).toContain("findPublishableProduct");
    expect(contactsRoute).toContain("idempotencyKey");
    expect(leadService).toContain("contactRepository.searchIdentities");
    expect(leadService).toContain('contactEffects.createLead');
    expect(leadService).toContain('"wordpress.lead.request.received"');
    expect(businessEvents).toContain('type: z.literal("wordpress.lead.request.received")');
    expect(pluginWebhooks).toContain("function receive_lead");
    expect(pluginWebhooks).toContain("Lumark_Connect_Client::submit_lead");
    expect(pluginWebhooks).toContain("lumark_lead_rate_");
    expect(pluginRender).toContain("data-lumark-lead-form");
    expect(pluginRender).toContain("privacy_consent");
  });

  it("permite configurar el color del texto del botón de contacto", () => {
    const admin = read("plugin", "lumark-connect", "admin", "class-lumark-admin.php");
    const render = read("plugin", "lumark-connect", "includes", "class-lumark-render.php");
    const css = read("plugin", "lumark-connect", "assets", "lumark-connect.css");
    const boot = read("plugin", "lumark-connect", "lumark-connect.php");
    expect(admin).toContain("Color del texto del botón de contacto");
    expect(admin).toContain("'button_text_color'");
    expect(render).toContain("--lm-button-text:");
    expect(css).toContain("color:var(--lm-button-text,var(--lm-secondary,#b98a4b))");
    expect(boot).toContain("'button_text_color' => '#b98a4b'");
  });

  it("administra varios catálogos autorizados en una instalación WordPress", () => {
    const admin = read("plugin", "lumark-connect", "admin", "class-lumark-admin.php");
    const permissions = read("plugin", "lumark-connect", "includes", "class-lumark-permissions.php");
    const client = read("plugin", "lumark-connect", "includes", "class-lumark-client.php");
    const sync = read("plugin", "lumark-connect", "includes", "class-lumark-sync.php");
    const shortcodes = read("plugin", "lumark-connect", "public", "class-lumark-shortcodes.php");
    const webhooks = read("plugin", "lumark-connect", "includes", "class-lumark-webhooks.php");
    const crmWebhooks = read("src", "server", "connect", "webhooks.ts");
    expect(permissions).toContain("lumark_connect_connections");
    expect(permissions).toContain("connection_status");
    expect(permissions).toContain("Lumark_Connect_Client::protect((string) $legacy['api_key'])");
    expect(permissions).toContain("delete_option('lumark_connect_inventory')");
    expect(admin).toContain("connection_selected[");
    expect(admin).toContain("Conectar inventario");
    expect(client).toContain("api_key_cipher");
    expect(client).toContain("CONNECTIONS_OPTION");
    expect(client).toContain("if (!$verified && $secret !== '')");
    expect(sync).toContain("function run(bool $manual = false, ?string $connectionId = null)");
    expect(sync).toContain("function items(bool $selectedOnly = true)");
    expect(sync).toContain("__lumark_connection_id");
    expect(sync).toContain("credentials_or_permission_revoked");
    expect(sync).toContain("can('property.read', $connectionId)");
    expect(shortcodes).toContain("Lumark_Connect_Sync::items()");
    expect(shortcodes).toContain("--([a-f0-9]{24})$");
    expect(webhooks).toContain("$decoded['integrationId']");
    expect(crmWebhooks).toContain("integrationId: integration.publicId");
  });

  it("permite elegir tipos, categorías y productos por integración", () => {
    const integrationsClient = read("src", "components", "settings", "integrations-client.tsx");
    expect(integrationsClient).toContain("PublicationRulesEditor");
    expect(integrationsClient).toContain("Configurar productos y categorías visibles");
    expect(integrationsClient).toContain('modo: mode');
    expect(integrationApi).toContain('categorias: z.array');
    expect(integrationApi).toContain('seleccionados: z.array');
    expect(integrationApi).toContain('deliverConnectEvent(updated, "permisos.cambiados"');
    expect(inventory).toContain("inArray(schema.catalogProduct.tipo, inventoryTypes)");
    expect(publicationRules).toContain("connectCatalogCategory(product.tipo, product.caracteristicas)");
    expect(publicationRules).toContain('rules.modo === "seleccionados"');
  });

  it("registra webhooks automáticamente con prueba firmada y anti-SSRF", () => {
    const register = read("src", "app", "api", "connect", "v1", "webhooks", "register", "route.ts");
    const pluginWebhooks = read("plugin", "lumark-connect", "includes", "class-lumark-webhooks.php");
    expect(register).toContain("validateWebhookUrl");
    expect(register).toContain("webhook.prueba");
    expect(register).toContain("webhookSecret");
    expect(register).toContain("authenticateApiKey");
    expect(pluginWebhooks).toContain("'permisos.cambiados'");
    expect(pluginWebhooks).toContain("wp_schedule_single_event");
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
    expect(sync).toContain("self::report($settings, count($syncedItems), $now);");
    expect(sync).not.toContain("self::report($count, time());");
  });

  it("nunca expone campos privados del CRM", () => {
    for (const field of ["cost", "commission", "owner", "documents", "organizationId"]) {
      expect(contract).toContain(`"${field}"`);
    }
    expect(inventory).toContain("CONNECT_PRIVATE_FIELDS");
    expect(inventory).toContain("if (!ALLOWED.has(key)) continue;");
  });

  it("el endpoint publica solo los tipos permitidos por la integración", () => {
    expect(inventory).toContain("connectInventoryTypesForRules(rules)");
    expect(inventory).toContain("matchesConnectPublicationRules(p, rules)");
    expect(inventory).toContain("auth.organizationId");
  });

  it("aplica tipo, categoría y productos elegidos a la publicación", () => {
    const product = {
      id: "cat_producto_1",
      tipo: "producto",
      estado: "disponible",
      caracteristicas: { Categoría: "Servicios profesionales" },
    };
    const property = {
      id: "cat_inmueble_1",
      tipo: "inmueble",
      estado: "disponible",
      caracteristicas: { Subtipo: "Casa" },
    };
    expect(connectInventoryTypesForRules({ modo: "todas" })).toEqual(["inmueble"]);
    expect(matchesConnectPublicationRules(product, {
      modo: "todas", tipos: ["producto"], categorias: ["Servicios profesionales"], seleccionados: [],
    })).toBe(true);
    expect(matchesConnectPublicationRules(property, {
      modo: "todas", tipos: ["inmueble"], categorias: ["Departamento"], seleccionados: [],
    })).toBe(false);
    expect(matchesConnectPublicationRules(product, {
      modo: "seleccionados", tipos: ["producto"], categorias: [], seleccionados: [],
    })).toBe(false);
    expect(matchesConnectPublicationRules(product, {
      modo: "seleccionados", tipos: ["producto"], categorias: [], seleccionados: ["cat_producto_1"],
    })).toBe(true);
  });

  it("no deja disponible para publicación un inventario vendido, rentado, retirado o en borrador", () => {
    for (const estado of ["vendido", "rentado", "retirado", "borrador"] as const) {
      expect(availableForEstado(estado)).toBe(false);
      expect(matchesConnectPublicationRules({
        id: `cat_${estado}`,
        tipo: "inmueble",
        estado,
        available: false,
        caracteristicas: {},
      }, { modo: "todas", tipos: ["inmueble"] })).toBe(false);
    }
    expect(availableForEstado("reservado")).toBe(true);
    expect(availableForEstado("disponible")).toBe(true);
  });

  it("ofrece paletas rápidas y mantiene sincronizados los selectores del panel Diseño", () => {
    expect(admin).toContain("Paletas rápidas");
    expect(admin).toContain("data-design-palette");
    expect(adminJs).toContain("function applyPalette(name)");
    expect(adminJs).toContain("data-color-text");
    expect(adminCss).toContain(".lumark-palette-swatches i");
    expect(adminCss).not.toContain(".lumark-tabs{display:flex;flex-wrap:wrap;gap:6px;border-bottom:");
  });

  it("convierte las fotos del CRM en URLs absolutas para WordPress", () => {
    expect(absoluteConnectAssetUrl("/api/media/public/org_1/catalog/photo.jpg", "https://crm.example.test/"))
      .toBe("https://crm.example.test/api/media/public/org_1/catalog/photo.jpg");
    expect(absoluteConnectAssetUrl("javascript:alert(1)", "https://crm.example.test")).toBeNull();
    expect(inventory).toContain("absoluteConnectAssetUrl(primary[p.id]!.url, crmBaseUrl)");
    expect(inventory).toContain("absoluteConnectAssetUrl(img.url, crmBaseUrl)");
  });

  it("migra galerías y características a tarjetas sin reemplazar la configuración visual", () => {
    const boot = read("plugin", "lumark-connect", "lumark-connect.php");
    const render = read("plugin", "lumark-connect", "includes", "class-lumark-render.php");
    expect(boot).toContain("function lumark_connect_upgrade_settings");
    expect(boot).toContain("foreach (['fotoPrincipal', 'galeria', 'caracteristicas', 'estado'] as $field)");
    expect(boot).toContain("foreach (['tipo', 'galeria', 'caracteristicas', 'estado', 'disponibilidad'] as $field)");
    expect(boot).toContain("'card_fields' => ['fotoPrincipal', 'galeria', 'name', 'descripcion', 'precio', 'caracteristicas', 'estado']");
    expect(render).toContain("private static function images(array $item, array $allowedFields, string $connectionId = '')");
    expect(render).toContain("in_array('fotoPrincipal', $allowedFields, true)");
  });

  it("renderiza carrusel de detalle accesible y carga su controlador frontend", () => {
    const render = read("plugin", "lumark-connect", "includes", "class-lumark-render.php");
    const shortcodes = read("plugin", "lumark-connect", "public", "class-lumark-shortcodes.php");
    const script = read("plugin", "lumark-connect", "assets", "lumark-connect.js");
    expect(render).toContain("data-lumark-carousel");
    expect(render).toContain("data-lumark-step");
    expect(render).toContain("lumark-card__placeholder");
    expect(shortcodes).toContain("lumark-connect-frontend");
    expect(script).toContain("ArrowLeft");
    expect(script).toContain("aria-pressed");
    expect(script).toContain("}, 3000)");
  });

  it("renderiza carrusel de tarjeta y CTA de WhatsApp configurable", () => {
    const render = read("plugin", "lumark-connect", "includes", "class-lumark-render.php");
    const admin = read("plugin", "lumark-connect", "admin", "class-lumark-admin.php");
    expect(render).toContain("private static function cardCarousel(array $images, string $url, string $alt)");
    expect(render).toContain("https://wa.me/");
    expect(render).toContain("Financiamiento");
    expect(render).toContain("__availability");
    expect(admin).toContain("private function tab_whatsapp(): void");
    expect(admin).toContain("data-design-color");
    expect(admin).toContain("data-design-range");
  });

  it("el shortcode puede filtrar por tipo de inventario y categoría", () => {
    const shortcodes = read("plugin", "lumark-connect", "public", "class-lumark-shortcodes.php");
    expect(shortcodes).toContain("'categoria' => sanitize_text_field");
    expect(shortcodes).toContain("$_GET['lm_categoria']");
    expect(shortcodes).toContain("$_GET['lm_tipo']");
  });

  it("permite asignar categorías a productos desde el CRM", () => {
    const catalogUi = read("src", "components", "catalog", "catalog-client.tsx");
    expect(catalogUi).toContain('categoria: "Categoría"');
    expect(catalogUi).toContain('id="prod-categoria"');
  });

  it("muestra un botón de guardado en la pestaña de permisos y campos", () => {
    expect(admin).toContain("if ($tab === 'permisos')");
    expect(admin).toContain("$saveLabel = $tab === 'permisos'");
    expect(admin).toContain("'permisos' => 'Permisos y campos'");
    expect(admin).toContain('name="lc_action" value="save"');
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

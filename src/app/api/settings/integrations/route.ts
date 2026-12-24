import { publicMessage } from "@/lib/public-error";
import { and, count, desc, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { newId } from "@/lib/db/ids";
import { parseBody, withPermission, apiError, requireAdvisorSettingsModule } from "@/lib/api";
import { encryptSecret, decryptSecret } from "@/lib/crypto";
import {
  CONNECT_PERMISSIONS,
  CONNECT_PUBLIC_FIELDS,
  CONNECT_EVENTS,
  CONNECT_DEFAULT_PERMISSIONS,
  CONNECT_DEFAULT_FIELDS,
} from "@/lib/connect/contract";
import { buildPanelKey } from "@/lib/connect/panel-key";
import {
  createCredentials,
  normalizePermissions,
  normalizeEvents,
  normalizeFields,
  parseDomain,
} from "@/server/connect/auth";
import { validateWebhookUrl } from "@/server/webhooks/url";
import { deliverConnectEvent } from "@/server/connect/webhooks";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { getEnv } from "@/lib/env";
import { getBusinessSettings } from "@/server/business-settings";
import { createConnectUserToken } from "@/server/connect/user-auth";
import { CONNECT_INVENTORY_TYPES, connectCatalogCategory } from "@/lib/connect/catalog";
import { INVENTARIO_ESTADOS } from "@/lib/catalog-schema";

export const dynamic = "force-dynamic";
const LUMARK_CONNECT_PLUGIN_VERSION = "3.2.0";

const createSchema = z.object({
  siteUrl: z.string().min(3).max(1024),
  environment: z.enum(["local", "pruebas", "produccion"]).default("produccion"),
});

const publishRulesSchema = z.object({
  modo: z.enum(["todas", "seleccionados"]).optional(),
  tipos: z.array(z.enum(CONNECT_INVENTORY_TYPES)).max(2).optional(),
  categorias: z.array(z.string().trim().min(1).max(120)).max(100).optional(),
  seleccionados: z.array(z.string().min(1).max(255)).max(500).optional(),
  estados: z.array(z.enum(INVENTARIO_ESTADOS)).optional(),
  operaciones: z.array(z.enum(["Venta", "Renta"])).optional(),
  excluidos: z.array(z.string().min(1).max(255)).max(500).optional(),
  soloDestacadas: z.boolean().optional(),
}).passthrough();

const updateSchema = z.object({
  integrationId: z.string().min(1),
  name: z.string().min(2).max(200).optional(),
  siteUrl: z.string().min(3).max(1024).optional(),
  description: z.string().max(1000).optional(),
  status: z.enum(["activa", "desconectada", "revocada"]).optional(),
  permissions: z.array(z.enum(CONNECT_PERMISSIONS)).optional(),
  fields: z.array(z.enum(CONNECT_PUBLIC_FIELDS)).optional(),
  publishRules: publishRulesSchema.optional(),
  webhookUrl: z.string().max(1024).nullable().optional(),
  webhookEvents: z.array(z.enum(CONNECT_EVENTS)).optional(),
});

function publicIntegration(row: typeof schema.connectIntegration.$inferSelect) {
  return {
    id: row.id,
    publicId: row.publicId,
    name: row.name,
    siteUrl: row.siteUrl,
    environment: row.environment,
    description: row.description,
    status: row.status,
    permissions: row.permissions,
    fields: row.publicFields,
    publishRules: row.publishRules,
    webhookUrl: row.webhookUrl,
    webhookEvents: row.webhookEvents,
    hasWebhookSecret: Boolean(row.webhookSecretCipher),
    lastSyncAt: row.lastSyncAt,
    createdAt: row.createdAt,
  };
}

export const GET = withPermission("settings:access", async (session) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/integrations");
  if (blocked) return blocked;
  const db = getDb();
  const result = await Promise.all([
    db.select().from(schema.connectIntegration)
      .where(scoped(schema.connectIntegration.organizationId, session.organizationId))
      .orderBy(desc(schema.connectIntegration.createdAt)),
    db.select({
      integrationId: schema.connectApiKey.integrationId,
      keyPrefix: schema.connectApiKey.keyPrefix,
      name: schema.connectApiKey.name,
      lastUsedAt: schema.connectApiKey.lastUsedAt,
      expiresAt: schema.connectApiKey.expiresAt,
      revokedAt: schema.connectApiKey.revokedAt,
      createdAt: schema.connectApiKey.createdAt,
    }).from(schema.connectApiKey)
      .where(scoped(schema.connectApiKey.organizationId, session.organizationId)),
    db.select({
      integrationId: schema.connectEvent.integrationId,
      status: schema.connectEvent.status,
      eventType: schema.connectEvent.eventType,
      createdAt: schema.connectEvent.createdAt,
    }).from(schema.connectEvent)
      .where(scoped(schema.connectEvent.organizationId, session.organizationId))
      .orderBy(desc(schema.connectEvent.createdAt))
      .limit(200),
    db.select().from(schema.connectAudit)
      .where(scoped(schema.connectAudit.organizationId, session.organizationId))
      .orderBy(desc(schema.connectAudit.createdAt))
      .limit(200),
  ]).catch((error: unknown) => {
    // Solo diagnosticar la migración si Postgres identifica una de sus tablas.
    // Errores de conexión u otras consultas siguen el manejo normal de withOwner.
    for (let cause = error, depth = 0; cause instanceof Error && depth < 4; cause = cause.cause, depth++) {
      if ("code" in cause && cause.code === "42P01" && /\bconnect_(integration|api_key|audit|event)\b/.test(cause.message)) {
        return apiError(503, "connect_schema_missing", "Faltan tablas de WordPress Connect. Revisa la migración 0101 en esta instalación del CRM.");
      }
    }
    throw error;
  });
  if (result instanceof Response) return result;
  const [integrations, keys, events, audit] = result;
  const [organizationRows, businessSettings, catalogGroups, sampleProperties, catalogProducts] = await Promise.all([
    db.select({ name: schema.organization.name }).from(schema.organization)
      .where(eq(schema.organization.id, session.organizationId)).limit(1),
    getBusinessSettings(session.organizationId),
    db.select({ tipo: schema.catalogProduct.tipo, total: count() }).from(schema.catalogProduct)
      .where(scoped(schema.catalogProduct.organizationId, session.organizationId))
      .groupBy(schema.catalogProduct.tipo),
    db.select({ name: schema.catalogProduct.name }).from(schema.catalogProduct)
      .where(scoped(
        schema.catalogProduct.organizationId,
        session.organizationId,
        and(eq(schema.catalogProduct.tipo, "inmueble"), ne(schema.catalogProduct.estado, "retirado"))
      ))
      .orderBy(desc(schema.catalogProduct.createdAt)).limit(3),
    db.select({
      id: schema.catalogProduct.id,
      name: schema.catalogProduct.name,
      tipo: schema.catalogProduct.tipo,
      estado: schema.catalogProduct.estado,
      caracteristicas: schema.catalogProduct.caracteristicas,
    }).from(schema.catalogProduct)
      .where(scoped(schema.catalogProduct.organizationId, session.organizationId))
      .orderBy(desc(schema.catalogProduct.createdAt)).limit(500),
  ]);
  const source = {
    organizationName: organizationRows[0]?.name ?? "",
    businessName: businessSettings.companyName || "",
    propertiesCount: Number(catalogGroups.find((row) => row.tipo === "inmueble")?.total ?? 0),
    otherProductsCount: catalogGroups
      .filter((row) => row.tipo !== "inmueble")
      .reduce((sum, row) => sum + Number(row.total), 0),
    sampleProperties: sampleProperties.map((row) => row.name),
  };
  const dashboard = {
    total: integrations.length,
    activas: integrations.filter((i) => i.status === "activa").length,
    desconectadas: integrations.filter((i) => i.status === "desconectada").length,
    revocadas: integrations.filter((i) => i.status === "revocada").length,
    solicitudes: audit.length,
    errores: audit.filter((a) => a.statusCode >= 400).length,
    webhooksEnviados: events.length,
    webhooksPendientes: events.filter((e) => e.status === "pendiente").length,
  };
  const zipPath = path.join(process.cwd(), "public", "plugin", "lumark-connect.zip");
  const zipBytes = existsSync(zipPath) ? readFileSync(zipPath) : null;
  const plugin = {
    name: "WordPress Panel CRM",
    version: LUMARK_CONNECT_PLUGIN_VERSION,
    description: "Un plugin para publicar inventario y mostrar el panel CRM por usuario en WordPress.",
    requiresWordPress: "6.4+",
    requiresPHP: "8.1+",
    updatedAt: "2026-12-23",
    sizeBytes: zipBytes?.length ?? 0,
    sha256: zipBytes ? createHash("sha256").update(zipBytes).digest("hex") : null,
    downloadUrl: `/plugin/lumark-connect.zip?v=${LUMARK_CONNECT_PLUGIN_VERSION}`,
    changelog: [
      "Botones del panel que crean prospectos, tareas y ofertas en el CRM",
      "Formulario de prospectos para la web y catálogo rediseñado",
      "Plugin unificado WordPress Panel CRM; conserva el protocolo y los shortcodes anteriores",
      "Una clave personal lmkp1 conecta el panel por rol y el inventario",
      "Webhooks autorregistrados y sincronización WP-Cron",
      "Panel progresivo y personalización visual",
    ],
  };
  return Response.json({
    crmUrl: getEnv().APP_BASE_URL.replace(/\/$/, ""),
    source,
    plugin,
    dashboard,
    integrations: integrations.map(publicIntegration),
    keys,
    events,
    audit,
    catalog: {
      permissions: CONNECT_PERMISSIONS,
      fields: CONNECT_PUBLIC_FIELDS,
      events: CONNECT_EVENTS,
      products: catalogProducts.map((product) => ({
        id: product.id,
        name: product.name,
        tipo: product.tipo,
        estado: product.estado,
        categoria: connectCatalogCategory(product.tipo, product.caracteristicas),
      })),
    },
  });
});

/** Crea la integración y devuelve las credenciales una sola vez. */
export const POST = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/integrations");
  if (blocked) return blocked;
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  let site: URL;
  try {
    site = parseDomain(body.data.siteUrl);
  } catch (err) {
    return apiError(422, "invalid_site", publicMessage(err, "Dominio inválido"));
  }
  const creds = await createCredentials();
  const id = newId("connectIntegration");
  const publicId = `int_${randomBytes(12).toString("hex")}`;
  const permissions = [...CONNECT_DEFAULT_PERMISSIONS];
  const fields = [...CONNECT_DEFAULT_FIELDS];
  const name = site.hostname.replace(/^www\./, "");
  await getDb().insert(schema.connectIntegration).values({
    id,
    organizationId: session.organizationId,
    publicId,
    name,
    siteUrl: site.toString(),
    environment: body.data.environment,
    description: null,
    permissions: normalizePermissions(permissions),
    publicFields: normalizeFields(fields),
    publishRules: { modo: "todas", tipos: ["inmueble"], categorias: [], seleccionados: [] },
    webhookEvents: [],
    status: "activa",
  });
  await getDb().insert(schema.connectApiKey).values({
    id: newId("connectApiKey"),
    organizationId: session.organizationId,
    integrationId: id,
    keyPrefix: creds.apiKey.slice(0, 16),
    keyHash: creds.apiKeyHash,
    secretHash: creds.apiSecretHash,
    name: "Principal",
    permissions: normalizePermissions(permissions),
  });
  const crmUrl = getEnv().APP_BASE_URL.replace(/\/$/, "");
  const panelToken = await createConnectUserToken({
    organizationId: session.organizationId,
    integrationId: id,
    userId: session.userId,
  });
  if (!panelToken) return apiError(500, "panel_key_failed", "No se pudo crear la clave de acceso del sitio.");
  return Response.json({
    integration: publicIntegration({
      ...(await getDb().select().from(schema.connectIntegration).where(eq(schema.connectIntegration.id, id)).limit(1))[0]!,
    }),
    credentials: {
      connectionKey: buildPanelKey(crmUrl, panelToken.token),
      apiKey: panelToken.token,
      integrationId: publicId,
      apiBaseUrl: "/api/connect/v1",
      crmUrl,
    },
  }, { status: 201 });
});

export const PATCH = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/integrations");
  if (blocked) return blocked;
  const body = await parseBody(req, updateSchema);
  if (!body.ok) return body.response;
  const d = body.data;
  const rows = await getDb().select().from(schema.connectIntegration)
    .where(scoped(schema.connectIntegration.organizationId, session.organizationId, eq(schema.connectIntegration.id, d.integrationId)))
    .limit(1);
  const current = rows[0];
  if (!current) return apiError(404, "not_found", "Integración no encontrada");
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (d.name) set.name = d.name;
  if (d.siteUrl) {
    try {
      const nextSiteUrl = parseDomain(d.siteUrl).toString();
      set.siteUrl = nextSiteUrl;
      if (nextSiteUrl !== current.siteUrl) {
        // The old webhook points to the previous WordPress domain. Force the
        // unified plugin to reconnect instead of silently delivering nowhere.
        set.webhookUrl = null;
        set.webhookSecretCipher = null;
        set.webhookSecretIv = null;
        set.webhookSecretTag = null;
      }
    }
    catch (err) { return apiError(422, "invalid_site", publicMessage(err, "Dominio inválido")); }
  }
  if (d.description !== undefined) set.description = d.description;
  if (d.status) set.status = d.status;
  if (d.permissions) set.permissions = normalizePermissions(d.permissions);
  if (d.fields) set.publicFields = normalizeFields(d.fields);
  if (d.publishRules) set.publishRules = d.publishRules;
  if (d.webhookEvents) set.webhookEvents = normalizeEvents(d.webhookEvents);
  if (d.webhookUrl !== undefined) {
    if (d.webhookUrl === null) {
      set.webhookUrl = null;
      set.webhookSecretCipher = null;
      set.webhookSecretIv = null;
      set.webhookSecretTag = null;
    } else {
      try { await validateWebhookUrl(d.webhookUrl); }
      catch (err) { return apiError(422, "invalid_webhook", publicMessage(err, "URL no válida")); }
      set.webhookUrl = d.webhookUrl;
      const secret = `lmw_${randomBytes(32).toString("base64url")}`;
      const enc = encryptSecret(secret);
      set.webhookSecretCipher = enc.cipher;
      set.webhookSecretIv = enc.iv;
      set.webhookSecretTag = enc.tag;
      await getDb().update(schema.connectApiKey).set({ permissions: [...new Set([...(current.permissions ?? []), "webhook.receive"])] })
        .where(scoped(schema.connectApiKey.organizationId, session.organizationId, eq(schema.connectApiKey.integrationId, current.id)));
    }
  }
  if (d.permissions) {
    // La clave nunca puede más que la integración; al cambiar una, cambia la otra.
    await getDb().update(schema.connectApiKey).set({ permissions: normalizePermissions(d.permissions) })
      .where(scoped(schema.connectApiKey.organizationId, session.organizationId, eq(schema.connectApiKey.integrationId, current.id)));
  }
  await getDb().update(schema.connectIntegration).set(set)
    .where(scoped(schema.connectIntegration.organizationId, session.organizationId, eq(schema.connectIntegration.id, current.id)));
  const updated = (await getDb().select().from(schema.connectIntegration).where(eq(schema.connectIntegration.id, current.id)).limit(1))[0]!;
  if ((d.publishRules !== undefined || d.permissions !== undefined || d.fields !== undefined)
    && updated.webhookUrl
    && updated.webhookSecretCipher
    && updated.webhookSecretIv
    && updated.webhookSecretTag) {
    await deliverConnectEvent(updated, "permisos.cambiados", {
      motivo: "configuracion_de_publicacion_actualizada",
    }, {
      maxRetries: 0,
      secret: decryptSecret({
        cipher: updated.webhookSecretCipher,
        iv: updated.webhookSecretIv,
        tag: updated.webhookSecretTag,
      }),
    });
  }
  return Response.json({ integration: publicIntegration(updated), webhookSecret: d.webhookUrl ? decryptSecret({ cipher: updated.webhookSecretCipher!, iv: updated.webhookSecretIv!, tag: updated.webhookSecretTag! }) : null });
});

const keySchema = z.object({
  integrationId: z.string().min(1),
  action: z.enum(["rotar", "revocar", "activar", "emitir", "eliminar"]),
  name: z.string().max(120).optional(),
  permissions: z.array(z.enum(CONNECT_PERMISSIONS)).optional(),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

export const PUT = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/integrations");
  if (blocked) return blocked;
  const body = await parseBody(req, keySchema);
  if (!body.ok) return body.response;
  const d = body.data;
  const integration = (await getDb().select().from(schema.connectIntegration)
    .where(scoped(schema.connectIntegration.organizationId, session.organizationId, eq(schema.connectIntegration.id, d.integrationId)))
    .limit(1))[0];
  if (!integration) return apiError(404, "not_found", "Integración no encontrada");
  if (d.action === "eliminar") {
    if (integration.status !== "revocada") {
      return apiError(409, "integration_must_be_revoked", "Revoca la integración antes de eliminarla.");
    }
    await getDb().delete(schema.connectIntegration)
      .where(scoped(schema.connectIntegration.organizationId, session.organizationId, eq(schema.connectIntegration.id, integration.id)));
    return Response.json({ ok: true, deleted: true });
  }
  const keys = await getDb().select().from(schema.connectApiKey)
    .where(scoped(schema.connectApiKey.organizationId, session.organizationId, eq(schema.connectApiKey.integrationId, d.integrationId)))
    .orderBy(desc(schema.connectApiKey.createdAt));
  const key = keys[0];
  if (d.action === "revocar") {
    if (!key) return apiError(404, "not_found", "Credencial no encontrada");
    await getDb().update(schema.connectApiKey).set({ revokedAt: new Date() })
      .where(scoped(schema.connectApiKey.organizationId, session.organizationId, eq(schema.connectApiKey.integrationId, integration.id)));
    await getDb().update(schema.connectIntegration).set({ status: "revocada", updatedAt: new Date() }).where(eq(schema.connectIntegration.id, integration.id));
    const secret = integration.webhookSecretCipher && integration.webhookSecretIv && integration.webhookSecretTag
      ? decryptSecret({ cipher: integration.webhookSecretCipher, iv: integration.webhookSecretIv, tag: integration.webhookSecretTag })
      : null;
    void deliverConnectEvent(integration, "integracion.revocada", { motivo: "credencial revocada" }, { maxRetries: 0, secret: secret ?? undefined });
    return Response.json({ ok: true, revoked: true });
  }
  if (d.action === "activar") {
    if (!key) return apiError(404, "not_found", "Credencial no encontrada");
    await getDb().update(schema.connectApiKey).set({ revokedAt: null }).where(eq(schema.connectApiKey.id, key.id));
    await getDb().update(schema.connectIntegration).set({ status: "activa", updatedAt: new Date() }).where(eq(schema.connectIntegration.id, integration.id));
    return Response.json({ ok: true, active: true });
  }
  const creds = await createCredentials();
  const perms = normalizePermissions(d.permissions ?? integration.permissions ?? []);
  if (d.action === "rotar" && key) {
    await getDb().update(schema.connectApiKey).set({ revokedAt: new Date() }).where(eq(schema.connectApiKey.id, key.id));
  }
  const id = newId("connectApiKey");
  await getDb().insert(schema.connectApiKey).values({
    id,
    organizationId: session.organizationId,
    integrationId: integration.id,
    keyPrefix: creds.apiKey.slice(0, 16),
    keyHash: creds.apiKeyHash,
    secretHash: creds.apiSecretHash,
    name: d.name ?? (d.action === "rotar" ? "Rotada" : "Principal"),
    permissions: perms,
    expiresAt: d.expiresInDays ? new Date(Date.now() + d.expiresInDays * 86_400_000) : null,
  });
  const crmUrl = getEnv().APP_BASE_URL.replace(/\/$/, "");
  const panelToken = await createConnectUserToken({
    organizationId: session.organizationId,
    integrationId: integration.id,
    userId: session.userId,
  });
  if (!panelToken) return apiError(500, "panel_key_failed", "No se pudo crear la clave personal del sitio.");
  return Response.json({
    ok: true,
    credentials: {
      connectionKey: buildPanelKey(crmUrl, panelToken.token),
      apiKey: panelToken.token,
      keyPrefix: panelToken.token.slice(0, 16),
    },
  }, { status: 201 });
});

const testSchema = z.object({ integrationId: z.string().min(1) });
export const DELETE = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/integrations");
  if (blocked) return blocked;
  const body = await parseBody(req, testSchema);
  if (!body.ok) return body.response;
  const integration = (await getDb().select().from(schema.connectIntegration)
    .where(scoped(schema.connectIntegration.organizationId, session.organizationId, eq(schema.connectIntegration.id, body.data.integrationId)))
    .limit(1))[0];
  if (!integration) return apiError(404, "not_found", "Integración no encontrada");
  const secret = integration.webhookSecretCipher && integration.webhookSecretIv && integration.webhookSecretTag
    ? decryptSecret({ cipher: integration.webhookSecretCipher, iv: integration.webhookSecretIv, tag: integration.webhookSecretTag })
    : null;
  const result = await deliverConnectEvent(integration, "webhook.prueba", { mensaje: "Prueba de WordPress Connect" }, { maxRetries: 0, secret: secret ?? undefined });
  return Response.json(result, { status: result.ok ? 200 : 502 });
});

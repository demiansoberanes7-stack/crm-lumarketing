import { getEnv } from "@/lib/env";
import { apiError } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { scoped } from "@/lib/db/tenant";
import {
  authenticateApiKey,
  checkConnectRateLimit,
  siteMatches,
} from "@/server/connect/auth";
import {
  CONNECT_API_VERSION,
  CONNECT_CAPABILITIES,
  CONNECT_ENDPOINTS,
  CONNECT_EVENTS,
  CONNECT_PUBLIC_FIELDS,
} from "@/lib/connect/contract";
import { getBusinessSettings } from "@/server/business-settings";

export const dynamic = "force-dynamic";

/**
 * GET /api/connect/v1/integrations — handshake de Lumark Connect.
 *
 * Con URL + API Key el plugin obtiene: identidad, versión del protocolo,
 * permisos concedidos, campos públicos, eventos y endpoints. No hay que
 * configurar nada más en WordPress.
 */
export async function GET(req: Request): Promise<Response> {
  if (!(await checkConnectRateLimit(req))) {
    return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  }
  const auth = await authenticateApiKey(
    req.headers.get("x-api-key"),
    req.headers.get("x-api-secret")
  );
  if (!auth) return apiError(401, "invalid_credentials", "API Key inválida, revocada o expirada");

  const rows = await getDb()
    .select()
    .from(schema.connectIntegration)
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        auth.organizationId,
        eq(schema.connectIntegration.id, auth.integrationId)
      )
    )
    .limit(1);
  const integration = rows[0];
  if (!integration) return apiError(404, "not_found", "Integración no encontrada");

  const [organizationRows, businessSettings] = await Promise.all([
    getDb().select({ name: schema.organization.name }).from(schema.organization)
      .where(eq(schema.organization.id, auth.organizationId)).limit(1),
    getBusinessSettings(auth.organizationId),
  ]);

  const declared = req.headers.get("x-lumark-site-url");
  const sameSite = siteMatches(declared, auth.siteUrl);
  const base = getEnv().APP_BASE_URL.replace(/\/$/, "");
  const publicFields = new Set(integration.publicFields ?? []);
  // WordPress needs this public discriminator to render the selected item type.
  publicFields.add("tipo");

  return Response.json({
    protocol: "lumark-connect",
    apiVersion: CONNECT_API_VERSION,
    crm: {
      name: "Lumark CRM",
      url: base,
      publicId: integration.publicId,
      organizationName: organizationRows[0]?.name ?? "",
      businessName: businessSettings.companyName,
    },
    integration: {
      publicId: integration.publicId,
      name: integration.name,
      siteUrl: auth.siteUrl,
      status: integration.status,
      environment: integration.environment,
      domainVerified: sameSite,
      permissions: [...auth.permissions],
      fields: [...publicFields].filter((f) =>
        (CONNECT_PUBLIC_FIELDS as readonly string[]).includes(f)
      ),
      events: integration.webhookEvents ?? [],
      webhook: {
        registered: Boolean(integration.webhookUrl && integration.webhookSecretCipher),
        url: integration.webhookUrl ?? null,
      },
      lastSyncAt: integration.lastSyncAt,
    },
    capabilities: CONNECT_CAPABILITIES,
    endpoints: CONNECT_ENDPOINTS,
    supportedEvents: CONNECT_EVENTS,
    docs: `${base}/settings/integrations`,
  });
}

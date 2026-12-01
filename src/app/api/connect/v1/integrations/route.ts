import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { hashSecret } from "@/server/connect/auth";
import { apiError } from "@/lib/api";

export const dynamic = "force-dynamic";

/** GET /api/connect/v1/integrations — estado de conexión de un sitio (con key). */
export async function GET(req: Request): Promise<Response> {
  const apiKey = req.headers.get("x-api-key");
  if (!apiKey) return apiError(401, "missing_key", "Falta X-API-Key");
  const keys = await getDb()
    .select()
    .from(schema.connectApiKey)
    .where(eq(schema.connectApiKey.keyHash, hashSecret(apiKey)))
    .limit(1);
  const key = keys[0];
  if (!key || key.revokedAt) return apiError(401, "invalid_key", "Credencial inválida o revocada");
  const rows = await getDb()
    .select()
    .from(schema.connectIntegration)
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        key.organizationId,
        eq(schema.connectIntegration.id, key.integrationId)
      )
    )
    .limit(1);
  const integration = rows[0];
  if (!integration) return apiError(404, "not_found", "Integración no encontrada");
  return Response.json({
    integration: {
      publicId: integration.publicId,
      name: integration.name,
      status: integration.status,
      environment: integration.environment,
      permissions: integration.permissions,
      fields: integration.publicFields,
      endpoints: ["/api/connect/v1/inventory", "/api/connect/v1/inventory/[id]", "/api/connect/v1/integrations"],
    },
  });
}

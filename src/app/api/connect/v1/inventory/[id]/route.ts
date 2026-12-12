import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { apiError } from "@/lib/api";

export const dynamic = "force-dynamic";

/** GET /api/connect/v1/inventory/[id] — ficha individual, requiere property.read. */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await ctx.params;
  const apiKey = req.headers.get("x-api-key");
  const apiSecret = req.headers.get("x-api-secret");
  const { checkConnectRateLimit } = await import("@/server/connect/auth");
  if (!(await checkConnectRateLimit(req))) return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  if (!apiKey) return apiError(401, "missing_key", "Falta X-API-Key");
  const { authenticateApiKey } = await import("@/server/connect/auth");
  const auth = await authenticateApiKey(apiKey, apiSecret);
  if (!auth) return apiError(401, "invalid_credentials", "Credenciales inválidas o revocadas");
  if (!auth.permissions.has("property.read")) return apiError(403, "forbidden", "Permiso property.read no concedido");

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

  const { findPublishableProduct } = await import("@/server/connect/inventory");
  const item = await findPublishableProduct(auth, integration, id);
  if (!item) return apiError(404, "not_found", "Propiedad no disponible para esta integración");
  return Response.json({ data: item });
}

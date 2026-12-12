import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { scoped } from "@/lib/db/tenant";
import { apiError, parseBody } from "@/lib/api";
import { authenticateApiKey, checkConnectRateLimit } from "@/server/connect/auth";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  pluginVersion: z.string().max(40).optional(),
  properties: z.number().int().min(0).max(1_000_000).optional(),
  syncedAt: z.string().datetime().optional(),
});

/** POST /api/connect/v1/report — estado real reportado por WordPress. */
export async function POST(req: Request): Promise<Response> {
  if (!(await checkConnectRateLimit(req))) return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  const auth = await authenticateApiKey(req.headers.get("x-api-key"), req.headers.get("x-api-secret"));
  if (!auth) return apiError(401, "invalid_credentials", "API Key inválida o revocada");
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const [integration] = await getDb()
    .select({ publishRules: schema.connectIntegration.publishRules })
    .from(schema.connectIntegration)
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        auth.organizationId,
        eq(schema.connectIntegration.id, auth.integrationId)
      )
    )
    .limit(1);
  if (!integration) return apiError(404, "not_found", "Integración no encontrada");

  // El reporte del plugin es informativo: NUNCA reemplaza las reglas de
  // publicación que el dueño configuró en el CRM (modo, estados, excluidos…).
  const rules = {
    ...(integration.publishRules ?? {}),
    pluginReport: {
      pluginVersion: body.data.pluginVersion ?? null,
      propiedadesSincronizadas: body.data.properties ?? null,
      reportedAt: new Date().toISOString(),
    },
  };
  await getDb()
    .update(schema.connectIntegration)
    .set({
      publishRules: rules,
      lastSyncAt: body.data.syncedAt ? new Date(body.data.syncedAt) : new Date(),
      updatedAt: new Date(),
    })
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        auth.organizationId,
        eq(schema.connectIntegration.id, auth.integrationId)
      )
    );
  return Response.json({ ok: true, reportedAt: new Date().toISOString() });
}

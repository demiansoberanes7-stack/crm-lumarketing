import { eq } from "drizzle-orm";
import { apiError } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { readLimitedBody } from "@/lib/http/body";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { authenticateApiKey, checkConnectRateLimit } from "@/server/connect/auth";
import { logConnectAudit } from "@/server/connect/user-auth";
import { createSiteLead, siteLeadSchema } from "@/server/connect/write";

export const dynamic = "force-dynamic";

/**
 * POST /api/connect/v1/leads — solicitud del formulario público de WordPress.
 * La envía el servidor del sitio con su clave: el navegador nunca la ve.
 */
export async function POST(req: Request): Promise<Response> {
  if (!(await checkConnectRateLimit(req))) {
    return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  }
  const auth = await authenticateApiKey(req.headers.get("x-api-key"), req.headers.get("x-api-secret"));
  if (!auth) return apiError(401, "invalid_credentials", "Credenciales de integración inválidas o revocadas");
  const respond = async (response: Response) => {
    // Sin datos personales en la bitácora: el prospecto vive en Prospectos.
    await logConnectAudit({
      organizationId: auth.organizationId,
      integrationId: auth.integrationId,
      method: "POST",
      endpoint: "/api/connect/v1/leads",
      statusCode: response.status,
      detail: "formulario web",
    });
    return response;
  };
  if (!auth.permissions.has("lead.create")) {
    return respond(apiError(403, "forbidden", "El CRM no recibe formularios de este sitio."));
  }
  const rate = await checkDistributedRateLimit(`connect-lead:${auth.integrationId}`, { windowMs: 10 * 60_000, max: 40 });
  if (!rate.allowed) {
    return respond(apiError(429, "rate_limited", "Recibimos muchas solicitudes. Espera unos minutos e intenta de nuevo."));
  }
  const raw = await readLimitedBody(req, 16_000);
  let json: unknown = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    // Cae en la validación de abajo.
  }
  const body = siteLeadSchema.safeParse(json);
  if (!body.success) {
    return respond(apiError(422, "invalid_body", body.error.issues[0]?.message ?? "Revisa los datos."));
  }
  const [integration] = await getDb()
    .select()
    .from(schema.connectIntegration)
    .where(scoped(schema.connectIntegration.organizationId, auth.organizationId, eq(schema.connectIntegration.id, auth.integrationId)))
    .limit(1);
  if (!integration) return apiError(401, "invalid_integration", "Integración no encontrada");
  const created = await createSiteLead(auth, integration, body.data);
  return respond(created.ok
    ? Response.json({ ok: true }, { status: 201 })
    : apiError(created.status, created.code, created.message));
}

import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { apiError } from "@/lib/api";
import { checkConnectRateLimit } from "@/server/connect/auth";
import {
  authenticateConnectUserToken,
  logConnectAudit,
  revokeConnectUserToken,
  type ConnectUserAuth,
} from "@/server/connect/user-auth";
import { getConnectOverview } from "@/server/connect/overview";
import { getConnectPanel } from "@/server/connect/panel";
import { CONNECT_USER_TOKEN_HEADER } from "@/lib/connect/contract";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function readKey(req: Request): string | null {
  return req.headers.get(CONNECT_USER_TOKEN_HEADER.toLowerCase())
    ?? req.headers.get("x-crm-panel-key")
    ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")
    ?? null;
}

async function authorizeKey(req: Request): Promise<
  | { user: ConnectUserAuth; integration: typeof schema.connectIntegration.$inferSelect }
  | Response
> {
  if (!(await checkConnectRateLimit(req))) {
    return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  }
  const user = await authenticateConnectUserToken(readKey(req));
  if (!user) return apiError(401, "invalid_panel_key", "Clave de acceso inválida, revocada o expirada");

  const rows = await getDb()
    .select()
    .from(schema.connectIntegration)
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        user.organizationId,
        eq(schema.connectIntegration.id, user.integrationId),
        eq(schema.connectIntegration.status, "activa")
      )
    )
    .limit(1);
  const integration = rows[0];
  if (!integration) return apiError(401, "invalid_integration", "El sitio ya no está conectado al CRM");
  return { user, integration };
}

/**
 * GET /api/connect/v1/panel — autentica SOLO la clave de acceso del panel y
 * devuelve identidad + resumen filtrado por el rol del usuario en el CRM.
 */
export async function GET(req: Request): Promise<Response> {
  const result = await authorizeKey(req);
  if (result instanceof Response) return result;
  const { user, integration } = result;
  const [overview, panel] = await Promise.all([getConnectOverview(user), getConnectPanel(user)]);
  await logConnectAudit({
    organizationId: user.organizationId,
    integrationId: integration.id,
    method: "GET",
    endpoint: "/api/connect/v1/panel",
    statusCode: 200,
    detail: `panel:${user.scope}`,
  });
  return Response.json({
    user: {
      name: user.name,
      email: user.email,
      role: user.role,
      scope: user.scope,
    },
    integration: {
      publicId: integration.publicId,
      name: integration.name,
      siteUrl: integration.siteUrl,
      permissions: integration.permissions ?? [],
    },
    expiresAt: user.expiresAt.toISOString(),
    ...overview,
    panel,
  }, { headers: NO_STORE });
}

/** DELETE /api/connect/v1/panel — desvincula la clave desde WordPress. */
export async function DELETE(req: Request): Promise<Response> {
  const result = await authorizeKey(req);
  if (result instanceof Response) return result;
  const { user, integration } = result;
  await revokeConnectUserToken({
    organizationId: user.organizationId,
    integrationId: integration.id,
    userId: user.userId,
  });
  await logConnectAudit({
    organizationId: user.organizationId,
    integrationId: integration.id,
    method: "DELETE",
    endpoint: "/api/connect/v1/panel",
    statusCode: 200,
    detail: "panel:revocada",
  });
  return Response.json({ ok: true }, { headers: NO_STORE });
}

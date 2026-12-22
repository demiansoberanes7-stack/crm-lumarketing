import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { apiError } from "@/lib/api";
import { requireSession, UnauthorizedError } from "@/lib/auth/session";
import { checkConnectRateLimit } from "@/server/connect/auth";
import {
  createConnectUserToken,
  revokeConnectUserToken,
} from "@/server/connect/user-auth";
import { CONNECT_USER_TOKEN_TTL_MS } from "@/lib/connect/contract";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

async function resolveIntegration(publicId: string | null, organizationId: string) {
  if (!publicId) return null;
  const rows = await getDb()
    .select()
    .from(schema.connectIntegration)
    .where(
      scoped(
        schema.connectIntegration.organizationId,
        organizationId,
        eq(schema.connectIntegration.publicId, publicId),
        eq(schema.connectIntegration.status, "activa")
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

/**
 * GET /api/connect/user-token?integration=int_...&redirect=1
 *
 * El usuario ya inició sesión en el CRM (Better Auth). El CRM emite un token
 * opaco ligado a su cuenta, a la organización y a la integración; nunca se
 * solicita ni se reenvía una contraseña a WordPress. Con `redirect=1` vuelve
 * a la URL registrada de la integración, sin aceptar destinos arbitrarios.
 */
export async function GET(req: Request): Promise<Response> {
  if (!(await checkConnectRateLimit(req))) {
    return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  }
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    if (error instanceof UnauthorizedError) return apiError(401, "unauthorized", "Inicia sesión en el CRM");
    throw error;
  }
  const url = new URL(req.url);
  const integration = await resolveIntegration(url.searchParams.get("integration"), session.organizationId);
  if (!integration) return apiError(404, "not_found", "Integración no encontrada o no activa");

  const issued = await createConnectUserToken({
    organizationId: session.organizationId,
    integrationId: integration.id,
    userId: session.userId,
  });
  if (!issued) return apiError(403, "forbidden", "Tu cuenta no pertenece a esta organización");

  const scope = session.role === "owner" || session.role === "admin" ? "admin" : "advisor";
  if (url.searchParams.get("redirect") === "1") {
    const returnUrl = new URL(integration.siteUrl);
    returnUrl.searchParams.set("lumark_connect_token", issued.token);
    return Response.redirect(returnUrl.toString(), 302);
  }
  return Response.json({
    token: issued.token,
    expiresAt: issued.expiresAt.toISOString(),
    ttlMs: CONNECT_USER_TOKEN_TTL_MS,
    integration: { publicId: integration.publicId, name: integration.name, siteUrl: integration.siteUrl },
    user: { role: session.role, scope },
  }, { headers: NO_STORE });
}

/** DELETE /api/connect/user-token?integration=int_... — revoca la sesión del usuario. */
export async function DELETE(req: Request): Promise<Response> {
  if (!(await checkConnectRateLimit(req))) {
    return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  }
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    if (error instanceof UnauthorizedError) return apiError(401, "unauthorized", "Inicia sesión en el CRM");
    throw error;
  }
  const url = new URL(req.url);
  const integration = await resolveIntegration(url.searchParams.get("integration"), session.organizationId);
  if (!integration) return apiError(404, "not_found", "Integración no encontrada o no activa");

  await revokeConnectUserToken({
    organizationId: session.organizationId,
    integrationId: integration.id,
    userId: session.userId,
  });
  return Response.json({ ok: true }, { headers: NO_STORE });
}

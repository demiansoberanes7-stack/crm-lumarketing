import { desc, eq, gt, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { apiError, requireAdvisorSettingsModule } from "@/lib/api";
import { requireSession, UnauthorizedError } from "@/lib/auth/session";
import { checkConnectRateLimit } from "@/server/connect/auth";
import {
  createConnectUserToken,
  revokeConnectUserToken,
} from "@/server/connect/user-auth";
import { CONNECT_USER_TOKEN_TTL_MS } from "@/lib/connect/contract";
import { buildPanelKey } from "@/lib/connect/panel-key";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const PLUGIN_VERSION = "3.1.0";

async function sessionOrResponse(): Promise<
  | { userId: string; organizationId: string; role: string }
  | Response
> {
  try {
    return await requireSession();
  } catch (error) {
    if (error instanceof UnauthorizedError) return apiError(401, "unauthorized", "Inicia sesión en el CRM");
    throw error;
  }
}

/** Lista sitios conectados y claves vigentes del usuario actual. */
export async function GET(): Promise<Response> {
  const session = await sessionOrResponse();
  if (session instanceof Response) return session;
  const blocked = await requireAdvisorSettingsModule(session, "/settings/integrations");
  if (blocked) return blocked;
  const db = getDb();
  const [integrations, keys, userRows] = await Promise.all([
    db
      .select({
        id: schema.connectIntegration.id,
        publicId: schema.connectIntegration.publicId,
        name: schema.connectIntegration.name,
        siteUrl: schema.connectIntegration.siteUrl,
      })
      .from(schema.connectIntegration)
      .where(
        scoped(
          schema.connectIntegration.organizationId,
          session.organizationId,
          eq(schema.connectIntegration.status, "activa")
        )
      ),
    db
      .select({
        id: schema.connectUserToken.id,
        integrationId: schema.connectUserToken.integrationId,
        createdAt: schema.connectUserToken.createdAt,
        expiresAt: schema.connectUserToken.expiresAt,
        lastUsedAt: schema.connectUserToken.lastUsedAt,
      })
      .from(schema.connectUserToken)
      .where(
        scoped(
          schema.connectUserToken.organizationId,
          session.organizationId,
          eq(schema.connectUserToken.userId, session.userId),
          isNull(schema.connectUserToken.revokedAt),
          gt(schema.connectUserToken.expiresAt, new Date())
        )
      )
      .orderBy(desc(schema.connectUserToken.createdAt)),
    db.select({ name: schema.user.name, email: schema.user.email }).from(schema.user)
      .where(eq(schema.user.id, session.userId)).limit(1),
  ]);
  const integrationsById = new Map(integrations.map((i) => [i.id, i]));
  return Response.json({
    user: {
      name: userRows[0]?.name ?? "",
      email: userRows[0]?.email ?? "",
      role: session.role,
      scope: session.role === "owner" || session.role === "admin" ? "admin" : "advisor",
    },
    integrations,
    keys: keys.map((k) => ({
      id: k.id,
      integrationId: k.integrationId,
      integrationName: integrationsById.get(k.integrationId)?.name ?? "",
      siteUrl: integrationsById.get(k.integrationId)?.siteUrl ?? "",
      createdAt: k.createdAt.toISOString(),
      expiresAt: k.expiresAt.toISOString(),
      lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
    })),
    plugin: {
      name: "WordPress Panel CRM",
      version: PLUGIN_VERSION,
      downloadUrl: `/plugin/lumark-connect.zip?v=${PLUGIN_VERSION}`,
    },
    endpoint: "/api/connect/v1/panel",
    ttlMs: CONNECT_USER_TOKEN_TTL_MS,
  }, { headers: NO_STORE });
}

/** Genera una clave de acceso nueva para el usuario actual y un sitio conectado. */
export async function POST(req: Request): Promise<Response> {
  if (!(await checkConnectRateLimit(req))) {
    return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  }
  const session = await sessionOrResponse();
  if (session instanceof Response) return session;
  const blocked = await requireAdvisorSettingsModule(session, "/settings/integrations");
  if (blocked) return blocked;
  let integrationId = "";
  try {
    integrationId = String((await req.json())?.integrationId ?? "");
  } catch {
    return apiError(400, "invalid_body", "Cuerpo JSON inválido");
  }
  if (!integrationId) return apiError(400, "invalid_body", "Selecciona un sitio conectado");

  const issued = await createConnectUserToken({
    organizationId: session.organizationId,
    integrationId,
    userId: session.userId,
  });
  if (!issued) return apiError(404, "not_found", "Sitio no encontrado o no activo");
  return Response.json({
    key: buildPanelKey(getEnv().APP_BASE_URL, issued.token),
    expiresAt: issued.expiresAt.toISOString(),
    endpoint: "/api/connect/v1/panel",
  }, { headers: NO_STORE });
}

/** Revoca la clave de acceso del usuario para un sitio. */
export async function DELETE(req: Request): Promise<Response> {
  const session = await sessionOrResponse();
  if (session instanceof Response) return session;
  const blocked = await requireAdvisorSettingsModule(session, "/settings/integrations");
  if (blocked) return blocked;
  let integrationId = "";
  try {
    integrationId = String((await req.json())?.integrationId ?? "");
  } catch {
    return apiError(400, "invalid_body", "Cuerpo JSON inválido");
  }
  if (!integrationId) return apiError(400, "invalid_body", "Selecciona un sitio");
  await revokeConnectUserToken({
    organizationId: session.organizationId,
    integrationId,
    userId: session.userId,
  });
  return Response.json({ ok: true }, { headers: NO_STORE });
}

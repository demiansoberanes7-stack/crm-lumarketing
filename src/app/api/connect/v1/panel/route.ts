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
import { createFromPanel, panelActionSchema } from "@/server/connect/write";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import { readLimitedBody } from "@/lib/http/body";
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

/**
 * POST /api/connect/v1/panel — alta de prospecto, tarea u oferta desde WordPress.
 * Exige que el dueño haya encendido `panel.write` y aplica las reglas del CRM
 * para quien firma: un asesor solo crea a su nombre y con sus clientes.
 */
export async function POST(req: Request): Promise<Response> {
  const result = await authorizeKey(req);
  if (result instanceof Response) return result;
  const { user, integration } = result;
  const respond = async (response: Response, detail: string) => {
    await logConnectAudit({
      organizationId: user.organizationId,
      integrationId: integration.id,
      method: "POST",
      endpoint: "/api/connect/v1/panel",
      statusCode: response.status,
      detail,
    });
    return response;
  };
  if (!(integration.permissions ?? []).includes("panel.write")) {
    return respond(apiError(403, "write_disabled", "El CRM no permite crear registros desde este sitio."), "panel:sin permiso");
  }
  const rate = await checkDistributedRateLimit(`connect-panel-write:${user.userId}`, { windowMs: 10 * 60_000, max: 60 });
  if (!rate.allowed) {
    return respond(apiError(429, "rate_limited", "Demasiados registros seguidos; espera unos minutos."), "panel:límite");
  }
  const raw = await readLimitedBody(req, 32_000);
  let json: unknown = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    // Cae en la validación de abajo.
  }
  const body = panelActionSchema.safeParse(json);
  if (!body.success) {
    return respond(apiError(422, "invalid_body", body.error.issues[0]?.message ?? "Revisa los datos."), "panel:datos inválidos");
  }
  const created = await createFromPanel(user, body.data);
  return respond(
    created.ok
      ? Response.json({ ok: true, id: created.id }, { status: 201, headers: NO_STORE })
      : apiError(created.status, created.code, created.message),
    `panel:${body.data.action}`
  );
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

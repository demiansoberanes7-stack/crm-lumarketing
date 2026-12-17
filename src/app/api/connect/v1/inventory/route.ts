import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { newId } from "@/lib/db/ids";
import { apiError } from "@/lib/api";
import {
  authenticateApiKey,
  checkConnectRateLimit,
  type ConnectAuth,
} from "@/server/connect/auth";
import { getPublicInventory } from "@/server/connect/inventory";
import { CONNECT_RATE_LIMIT } from "@/lib/connect/contract";

export const dynamic = "force-dynamic";

type Context = {
  auth: ConnectAuth;
  integration: typeof schema.connectIntegration.$inferSelect;
};

/** Rate limit en memoria por proceso; en multi-instancia se complementa con el gateway. */
const hits = new Map<string, { count: number; resetAt: number }>();
function rateLimited(key: string): boolean {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + CONNECT_RATE_LIMIT.windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > CONNECT_RATE_LIMIT.max;
}

async function authorize(req: Request, needed: string): Promise<Context | Response> {
  const started = Date.now();
  if (!(await checkConnectRateLimit(req))) return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  const auth = await authenticateApiKey(
    req.headers.get("x-api-key"),
    req.headers.get("x-api-secret")
  );
  if (!auth) return apiError(401, "invalid_credentials", "Credenciales de integración inválidas o revocadas");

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
  if (!integration) return apiError(401, "invalid_integration", "Integración no encontrada");

  const endpoint = new URL(req.url).pathname;
  const log = async (status: number, permission?: string) => {
    await getDb().insert(schema.connectAudit).values({
      id: newId("connectAudit"),
      organizationId: auth.organizationId,
      integrationId: auth.integrationId,
      method: req.method,
      endpoint,
      statusCode: status,
      permission,
      durationMs: Date.now() - started,
      detail: auth.integrationName.slice(0, 200),
    });
  };

  if (rateLimited(`${auth.keyId}:${endpoint}`)) {
    await log(429);
    return apiError(429, "rate_limited", "Demasiadas solicitudes; inténtalo de nuevo en un minuto");
  }
  if (!auth.permissions.has(needed)) {
    await log(403, needed);
    return apiError(403, "forbidden", `Permiso no concedido: ${needed}`);
  }
  void log;
  return { auth, integration };
}

function intParam(url: URL, name: string, fallback: number, min: number, max: number): number {
  const raw = url.searchParams.get(name);
  const n = raw === null ? fallback : Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** GET /api/connect/v1/inventory — inventario público y filtrable. */
export async function GET(req: Request): Promise<Response> {
  const ctx = await authorize(req, "inventory.read");
  if (ctx instanceof Response) return ctx;
  const url = new URL(req.url);
  const order = url.searchParams.get("order");
  const updatedAfterText = url.searchParams.get("updatedAfter");
  const updatedAfter = updatedAfterText ? new Date(updatedAfterText) : undefined;
  if (updatedAfterText && (!updatedAfter || Number.isNaN(updatedAfter.getTime()))) {
    return apiError(400, "invalid_updated_after", "updatedAfter debe ser una fecha ISO 8601 válida");
  }
  const limit = intParam(url, "limit", 24, 1, 100);
  const offset = intParam(url, "offset", 0, 0, 100_000);
  const result = await getPublicInventory(ctx.auth, ctx.integration, {
    limit,
    offset,
    operation: url.searchParams.get("operation") ?? undefined,
    tipo: url.searchParams.get("tipo") ?? undefined,
    featured: url.searchParams.get("featured") === "true" ? true : undefined,
    updatedAfter,
    order: order === "precio_asc" || order === "precio_desc" || order === "recientes" ? order : "recientes",
  });
  await getDb().insert(schema.connectAudit).values({
    id: newId("connectAudit"),
    organizationId: ctx.auth.organizationId,
    integrationId: ctx.auth.integrationId,
    method: "GET",
    endpoint: "/api/connect/v1/inventory",
    statusCode: 200,
    permission: "inventory.read",
    durationMs: 0,
    detail: `${result.items.length} resultados`,
  });
  return Response.json({
    data: result.items,
    pagination: { total: result.total, limit, offset, hasMore: result.hasMore },
    sync: {
      protocolVersion: "1.2.0",
      mode: result.mode,
      cursor: new Date().toISOString(),
      removedIds: result.removedIds,
      complete: !result.hasMore,
    },
    meta: { integration: ctx.auth.integrationName, permissions: [...ctx.auth.permissions] },
  });
}

/** POST /api/connect/v1/inventory/[...] — receiver de webhooks firmados (placeholder). */
export async function POST(): Promise<Response> {
  return apiError(405, "method_not_allowed", "Usa /api/connect/v1/webhooks/[id] para eventos entrantes");
}

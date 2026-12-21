import { z } from "zod";
import { performance } from "node:perf_hooks";
import { requireSession, UnauthorizedError, type SessionContext } from "@/lib/auth/session";
import { recordDiagnostic } from "@/server/diagnostics/logger";
import { errorCode } from "@/server/diagnostics/redact";
import { withDiagnosticCorrelation } from "@/server/diagnostics/context";
import { requirePermission, type Permission } from "@/lib/auth/permissions";
import { recordApiRequest } from "@/server/performance/request-metrics";

/** Respuesta de error estándar de la API interna (contrato api.md). */
export function apiError(
  status: number,
  code: string,
  message: string
): Response {
  return Response.json({ error: { code, message } }, { status });
}

function requestOperation(args: unknown[]): string | undefined {
  const request = args.find((value) => {
    if (!value || typeof value !== "object") return false;
    const candidate = value as { url?: unknown; method?: unknown };
    return typeof candidate.url === "string" && typeof candidate.method === "string";
  }) as { url: string; method: string } | undefined;
  if (!request) return undefined;
  try {
    return `${request.method.toUpperCase()} ${new URL(request.url).pathname}`;
  } catch {
    return request.method.toUpperCase();
  }
}

/**
 * Envuelve un route handler autenticado: resuelve la sesión (401 si no hay),
 * captura errores no controlados (500 sin stack) y deja pasar Response.
 */
export function withAuth<Args extends unknown[]>(
  handler: (session: SessionContext, ...args: Args) => Promise<Response>
): (...args: Args) => Promise<Response> {
  return async (...args: Args) => {
    const startedAt = performance.now();
    const operation = requestOperation(args) ?? "unknown";
    let session: SessionContext;
    try {
      session = await requireSession();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        recordApiRequest({ operation, durationMs: performance.now() - startedAt, status: 401 });
        return apiError(401, "unauthorized", "No autenticado");
      }
      recordApiRequest({ operation, durationMs: performance.now() - startedAt, status: 500 });
      throw err;
    }
    return withDiagnosticCorrelation(async (correlationId) => {
      let status = 500;
      try {
        const response = await handler(session, ...args);
        status = response.status;
        try { response.headers.set("x-correlation-id", correlationId); } catch { /* immutable response headers */ }
        return response;
      } catch (err) {
        await recordDiagnostic({
          organizationId: session.organizationId,
          source: "api",
          code: "api_failed",
          error: err,
          metadata: { operation: requestOperation(args) },
        });
        console.error("[api] request failed", {
          operation: requestOperation(args) ?? "unknown",
          correlationId,
          errorCode: errorCode(err),
          errorType: err instanceof Error ? err.name : typeof err,
        });
        const response = apiError(500, "internal", "Error interno");
        response.headers.set("x-correlation-id", correlationId);
        return response;
      } finally {
        recordApiRequest({
          operation,
          durationMs: performance.now() - startedAt,
          status,
          organizationId: session.organizationId,
          userId: session.userId,
        });
      }
    });
  };
}

/**
 * Autenticación más autorización. Las rutas deben declarar el permiso en el
 * módulo, incluso cuando el handler no recibe Request y no se puede inferir la
 * ruta de forma segura.
 */
export function withPermission<Args extends unknown[]>(
  permission: Permission,
  handler: (session: SessionContext, ...args: Args) => Promise<Response>,
  options: { assigned?: boolean | ((session: SessionContext, ...args: Args) => boolean | Promise<boolean>) } = {}
): (...args: Args) => Promise<Response> {
  return withAuth(async (session, ...args) => {
    const assigned = typeof options.assigned === "function"
      ? await options.assigned(session, ...args)
      : options.assigned;
    if (!requirePermission(session, permission, { assigned })) {
      return apiError(403, "forbidden", "No tienes permiso para esta operación");
    }
    return handler(session, ...args);
  });
}

export function withOwner<Args extends unknown[]>(handler: (session: SessionContext, ...args: Args) => Promise<Response>) {
  return withPermission<Args>("settings:access", async (session, ...args) => {
    if (session.role !== "owner") return apiError(403, "forbidden", "Sólo el propietario puede administrar esta configuración");
    return handler(session, ...args);
  });
}

/** Parsea el body JSON con un esquema Zod; inválido → Response 422. */
export async function parseBody<T>(
  req: Request,
  // `T` is the parsed output type; Zod 4 models input and output separately.
  // Keeping the input generic independent preserves `.default()` fields as
  // required in the parsed result.
  schema: z.ZodType<T, unknown>
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return {
      ok: false,
      response: apiError(422, "invalid_body", "El body debe ser JSON válido"),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
      .join("; ");
    return {
      ok: false,
      response: apiError(422, "invalid_body", detail),
    };
  }
  return { ok: true, data: parsed.data };
}

/**
 * Entero de un query param, siempre acotado.
 *
 * Existe porque varias rutas hacían `parseInt(url.searchParams.get("limit") ??
 * "50")` y se quedaban sin respaldo: `?limit=abc` produce `NaN`, Drizzle lo
 * manda como `LIMIT NaN`, Postgres rechaza la consulta y la ruta responde 500 —
 * que las pantallas leían como «no hay datos». Ausente, vacío o basura vuelven
 * al respaldo; lo negativo o desbordado se acota al rango permitido.
 */
export function intParam(
  url: URL,
  name: string,
  { fallback, min = 0, max }: { fallback: number; min?: number; max?: number }
): number {
  const raw = url.searchParams.get(name);
  const parsed = raw === null || raw.trim() === "" ? fallback : Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  const floored = Math.max(parsed, min);
  return max === undefined ? floored : Math.min(floored, max);
}

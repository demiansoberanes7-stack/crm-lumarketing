import { z } from "zod";
import { performance } from "node:perf_hooks";
import { requireSession, UnauthorizedError, type SessionContext } from "@/lib/auth/session";
import { recordDiagnostic } from "@/server/diagnostics/logger";
import { errorCode } from "@/server/diagnostics/redact";
import { withDiagnosticCorrelation } from "@/server/diagnostics/context";
import { requirePermission, type Permission } from "@/lib/auth/permissions";
import { recordApiRequest } from "@/server/performance/request-metrics";
import { ADVISOR_SETTINGS_MODULES, roleCanSee } from "@/config/nav";
import { getNavPreferences } from "@/server/nav-preferences";
import { canManageTeam } from "@/lib/auth/team-roles";
import { agendaEnabled } from "@/server/agenda/flag";
import { auditEnabled } from "@/server/audit/flag";

/** Respuesta de error estándar de la API interna (contrato api.md). */
export function apiError(
  status: number,
  code: string,
  message: string
): Response {
  return Response.json({ error: { code, message } }, { status });
}

function requestOf(args: unknown[]): Request | undefined {
  return args.find((value) => {
    if (!value || typeof value !== "object") return false;
    const candidate = value as { url?: unknown; method?: unknown };
    return typeof candidate.url === "string" && typeof candidate.method === "string";
  }) as Request | undefined;
}

function requestOperation(args: unknown[]): string | undefined {
  const request = requestOf(args);
  if (!request) return undefined;
  try {
    return `${request.method.toUpperCase()} ${new URL(request.url).pathname}`;
  } catch {
    return request.method.toUpperCase();
  }
}

/** Se carga solo con el registro de actividad encendido. */
async function startAudit(session: SessionContext, request: Request | undefined) {
  const [{ beginAudit }, { touchSession }] = await Promise.all([import("@/server/audit/record"), import("@/server/audit/last-seen")]);
  touchSession();
  return beginAudit(session, request);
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
        // SuspendedError es un UnauthorizedError: la sesión vale, el negocio no.
        if (err.name === "SuspendedError") {
          recordApiRequest({ operation, durationMs: performance.now() - startedAt, status: 403 });
          return apiError(403, "suspended", err.message);
        }
        recordApiRequest({ operation, durationMs: performance.now() - startedAt, status: 401 });
        return apiError(401, "unauthorized", "No autenticado");
      }
      recordApiRequest({ operation, durationMs: performance.now() - startedAt, status: 500 });
      throw err;
    }
    return withDiagnosticCorrelation(async (correlationId) => {
      let status = 500;
      try {
        const audit = auditEnabled() ? await startAudit(session, requestOf(args)) : null;
        const response = await handler(session, ...args);
        audit?.(response);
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
        // 57014: la base cortó la consulta por el límite de tiempo.
        const timedOut = errorCode(err) === "57014";
        if (timedOut) status = 503;
        const response = timedOut
          ? apiError(503, "timeout", "La consulta tardó demasiado. Inténtalo de nuevo.")
          : apiError(500, "internal", "Error interno");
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
    }, undefined, session.userId);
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

/**
 * Propietario o administrador: equipo y ajustes que no son credenciales. Las
 * conexiones, la IA, los webhooks y el mantenimiento siguen en `withOwner`.
 */
export function withAdmin<Args extends unknown[]>(handler: (session: SessionContext, ...args: Args) => Promise<Response>) {
  return withPermission<Args>("settings:access", async (session, ...args) => {
    if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración puede cambiar esta configuración");
    return handler(session, ...args);
  });
}

/**
 * Un módulo de Configuración habilitado para asesores solo abre su API cuando
 * el propietario lo activó para el rol. Administradores y propietarios siempre
 * conservan acceso.
 */
export async function requireAdvisorSettingsModule(
  session: SessionContext,
  href: string
): Promise<Response | null> {
  if (session.role === "owner" || session.role === "admin") return null;
  const settingsModule = ADVISOR_SETTINGS_MODULES.find((item) => item.href === href);
  if (!settingsModule) return apiError(403, "forbidden", "Módulo no disponible para tu rol.");
  if (settingsModule.agendaOnly && !agendaEnabled()) return apiError(404, "not_found", "Módulo no disponible.");
  const prefs = await getNavPreferences(session.organizationId);
  const enabled = !prefs.hidden.includes(href) && roleCanSee(session.role, prefs.roleVisibility[href] ?? "admin");
  if (!enabled) return apiError(403, "forbidden", "El propietario aún no ha habilitado este módulo para tu rol.");
  return null;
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

import { apiError, intParam, withPermission } from "@/lib/api";
import { authorizeManagerRole } from "@/lib/auth/resource-access";
import {
  listAuditEvents,
  type AuditResult,
} from "@/server/audit/service";

export const dynamic = "force-dynamic";

const RESULTS = new Set<AuditResult>(["success", "failure", "denied"]);

/**
 * Consulta administrativa de la bitácora de auditoría del negocio.
 * Siempre acotada a la organización de la sesión; nunca cruza tenants.
 */
export const GET = withPermission("settings:access", async (session, req: Request) => {
  const access = authorizeManagerRole(
    session.role,
    "Solo administración puede consultar la auditoría."
  );
  if (!access.allowed) return apiError(403, "forbidden", access.message);

  const url = new URL(req.url);
  const limit = intParam(url, "limit", { fallback: 50, min: 1, max: 200 });
  const offset = intParam(url, "offset", { fallback: 0, min: 0 });
  const resourceType = url.searchParams.get("resourceType")?.trim() || undefined;
  const action = url.searchParams.get("action")?.trim() || undefined;
  const resultParam = url.searchParams.get("result")?.trim() || undefined;
  if (resourceType && resourceType.length > 60) {
    return apiError(422, "invalid_query", "resourceType excede 60 caracteres");
  }
  if (action && action.length > 120) {
    return apiError(422, "invalid_query", "action excede 120 caracteres");
  }
  if (resultParam && !RESULTS.has(resultParam as AuditResult)) {
    return apiError(422, "invalid_query", "result debe ser success, failure o denied");
  }
  const parseDate = (value: string | null, field: string): Date | undefined | Response => {
    if (!value) return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return apiError(422, "invalid_query", `${field} no es una fecha válida`);
    }
    return date;
  };
  const from = parseDate(url.searchParams.get("from"), "from");
  const to = parseDate(url.searchParams.get("to"), "to");
  if (from instanceof Response) return from;
  if (to instanceof Response) return to;

  const records = await listAuditEvents(session.organizationId, {
    resourceType,
    action,
    result: resultParam as AuditResult | undefined,
    from: from as Date | undefined,
    to: to as Date | undefined,
    limit,
    offset,
  });
  return Response.json({ records, limit, offset });
});

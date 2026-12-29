import { apiError, withAuth } from "@/lib/api";
import { resolveDashboardScope } from "@/server/dashboard/access";
import { getInventoryLanding } from "@/server/catalog/inventory-landing";
import { landingMetrics } from "@/server/catalog/landing-metrics";

export const dynamic = "force-dynamic";

/** Visitas del catálogo web, con el mismo alcance que el resto del Dashboard. */
export const GET = withAuth(async (session, req: Request) => {
  const params = new URL(req.url).searchParams;
  const period = params.get("period") ?? "30d";
  if (!["7d", "30d", "90d", "1y"].includes(period)) return apiError(422, "invalid_period", "Período inválido");
  const scope = await resolveDashboardScope(session, params.get("asesor"), { withAdvisors: false });
  if (scope instanceof Response) return scope;
  const [{ enabled }, metrics] = await Promise.all([
    getInventoryLanding(session.organizationId),
    landingMetrics(session.organizationId, period, scope.advisorId),
  ]);
  return Response.json({ ...metrics, enabled });
});

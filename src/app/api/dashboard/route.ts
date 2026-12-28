import { apiError, withAuth } from "@/lib/api";
import { queryDashboard } from "@/server/dashboard/query";
import { getBusinessSettings } from "@/server/business-settings";
import { resolveDashboardScope } from "@/server/dashboard/access";
import { getConnectionsStatus } from "@/server/connections/status";

export const dynamic = "force-dynamic";
export const GET = withAuth(async (session, req: Request) => {
  const params = new URL(req.url).searchParams;
  const period = params.get("period") ?? "30d";
  if (!["7d", "30d", "90d", "1y"].includes(period)) return apiError(422, "invalid_period", "Período inválido");
  const [scope, business] = await Promise.all([
    resolveDashboardScope(session, params.get("asesor")),
    getBusinessSettings(session.organizationId),
  ]);
  if (scope instanceof Response) return scope;
  // El estado de las integraciones es del negocio, no de un asesor.
  const [data, connections] = await Promise.all([queryDashboard(session.organizationId, period, new Date(), {
    ...scope.access,
    timezone: business.timezone,
  }), scope.access.admin
    ? getConnectionsStatus(session.organizationId).catch(() => null)
    : null]);
  return Response.json({
    ...data,
    scope: { canFilter: scope.canFilter, advisorId: scope.advisorId, advisors: scope.advisors },
    usdMxnRate: business.usdMxnRate,
    integrationStatus: connections?.status ?? {},
    integrationFreshness: {
      googleBusinessLastSync: connections?.google_business_last_sync ?? null,
      mercadoLibreLastPolled: connections?.mercado_libre_last_polled ?? null,
      intelLastIngest: connections?.intel_last_ingest ?? null,
    },
  });
});

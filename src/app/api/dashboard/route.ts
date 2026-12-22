import { apiError, withAuth } from "@/lib/api";
import { queryDashboard } from "@/server/dashboard/query";
import { getBusinessSettings } from "@/server/business-settings";
import { canManageTeam } from "@/lib/auth/team-roles";
import { getConnectionsStatus } from "@/server/connections/status";

export const dynamic = "force-dynamic";
export const GET = withAuth(async (session, req: Request) => {
  const period = new URL(req.url).searchParams.get("period") ?? "30d";
  if (!["7d", "30d", "90d", "1y"].includes(period)) return apiError(422, "invalid_period", "Período inválido");
  const business = await getBusinessSettings(session.organizationId);
  const data = await queryDashboard(session.organizationId, period, new Date(), {
    userId: session.userId,
    admin: canManageTeam(session.role),
    timezone: business.timezone,
  });
  const connections = await getConnectionsStatus(session.organizationId).catch(() => null);
  return Response.json({
    ...data,
    usdMxnRate: business.usdMxnRate,
    integrationStatus: connections?.status ?? {},
    integrationFreshness: {
      googleBusinessLastSync: connections?.google_business_last_sync ?? null,
      mercadoLibreLastPolled: connections?.mercado_libre_last_polled ?? null,
      intelLastIngest: connections?.intel_last_ingest ?? null,
    },
  });
});

import { apiError, withAuth } from "@/lib/api";
import { buildAcquisition, type AcquisitionResponse } from "@/lib/acquisition-report";
import { getMetaCampaigns } from "@/server/ads/query";
import { resolveDashboardScope } from "@/server/dashboard/access";
import { acquisitionGroups } from "@/server/dashboard/acquisition";
import { getBusinessSettings } from "@/server/business-settings";
import { dashboardRange } from "@/server/dashboard/metrics";
import { featureOn } from "@/server/features";
import { socialCounts } from "@/server/social/service";
import { getSavedSegments, segmentContactIds } from "@/server/segments/service";

export const dynamic = "force-dynamic";

/** De dónde llegan los prospectos y en qué terminan, con el alcance del resto del Dashboard. */
export const GET = withAuth(async (session, req: Request) => {
  const params = new URL(req.url).searchParams;
  const period = params.get("period") ?? "30d";
  if (!["7d", "30d", "90d", "1y"].includes(period)) return apiError(422, "invalid_period", "Período inválido");
  const scope = await resolveDashboardScope(session, params.get("asesor"), { withAdvisors: false });
  if (scope instanceof Response) return scope;
  const [{ timezone }, saved] = await Promise.all([getBusinessSettings(session.organizationId), getSavedSegments(session.organizationId)]);
  const segmentId = params.get("segmento");
  const segment = segmentId ? saved.find((item) => item.id === segmentId) : undefined;
  if (segmentId && !segment) return apiError(404, "not_found", "Ese segmento ya no existe.");
  // La inversión es de todo el negocio: con una persona elegida no se puede repartir.
  const filtered = ["canal", "campana", "inmueble", "segmento"].some((name) => params.get(name));
  const [groups, meta, posts] = await Promise.all([
    acquisitionGroups(session.organizationId, period, timezone, scope.advisorId, segment ? await segmentContactIds(session.organizationId, segment, scope.advisorId) : null),
    scope.advisorId ? null : getMetaCampaigns(session.organizationId, period),
    featureOn("ads") && !filtered ? socialCounts(session.organizationId, dashboardRange(period, new Date(), timezone), scope.advisorId) : null,
  ]);
  const report = buildAcquisition(groups, meta?.campaigns ?? [], {
    channel: params.get("canal")?.slice(0, 120) || undefined,
    campaign: params.get("campana")?.slice(0, 255) || undefined,
    property: params.get("inmueble")?.slice(0, 500) || undefined,
    partial: Boolean(segment),
  });
  const spend = !meta ? "hidden" : meta.connection.status === "error" ? "error" : meta.campaigns.length ? "real" : meta.connection.status === "disconnected" ? "disconnected" : "empty";
  return Response.json({ ...report, segments: saved.flatMap((item) => (item.id ? [{ id: item.id, name: item.name }] : [])), spend, posts } satisfies AcquisitionResponse);
});

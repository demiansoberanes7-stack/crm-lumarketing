import { apiError, parseBody, withAuth } from "@/lib/api";
import { hasPermission } from "@/lib/auth/permissions";
import { zonedDateInput } from "@/lib/dates";
import { buildRealEstate, type RealEstateReport } from "@/lib/real-estate";
import { withManager } from "@/server/auth/advisor-scope";
import { getBusinessSettings } from "@/server/business-settings";
import { resolveDashboardScope, type DashboardScope } from "@/server/dashboard/access";
import { dashboardRange } from "@/server/dashboard/metrics";
import { listProjectMembers } from "@/server/projects/members";
import { goalsSchema, loadRealEstate, realEstateGoals, saveRealEstateGoals } from "@/server/real-estate";

export const dynamic = "force-dynamic";

export type RealEstateResponse = RealEstateReport & {
  label: string;
  scope: Pick<DashboardScope, "canFilter" | "advisorId" | "advisors"> & { money: boolean };
  /** Solo para quien puede cambiarlas. */
  goals: { teamCents: number | null; advisors: Record<string, number> } | null;
};

/** Cierres, precios, rentas y metas del inventario inmobiliario, con el alcance del resto del Dashboard. */
export const GET = withAuth(async (session, req: Request) => {
  const params = new URL(req.url).searchParams;
  const period = params.get("period") ?? "90d";
  if (!["7d", "30d", "90d", "1y"].includes(period)) return apiError(422, "invalid_period", "Período inválido");
  const scope = await resolveDashboardScope(session, params.get("asesor") || null);
  if (scope instanceof Response) return scope;
  const [{ timezone }, goals] = await Promise.all([getBusinessSettings(session.organizationId), realEstateGoals(session.organizationId)]);
  const now = new Date();
  const range = dashboardRange(period, now, timezone);
  const today = zonedDateInput(now, timezone);
  const money = hasPermission(session.role, "finances:access");
  // Dos años y días: el período anterior de «1 año» y los doce meses del pronóstico.
  const facts = await loadRealEstate(session.organizationId, { advisorId: scope.advisorId, since: new Date(now.getTime() - 735 * 86_400_000), range, money, today, now });
  const report = buildRealEstate(facts, {
    range: { from: range.from.getTime(), to: range.to.getTime() }, now: now.getTime(), today, monthOf: (at) => zonedDateInput(new Date(at), timezone).slice(0, 7),
    money, goals, advisorId: scope.advisorId, members: scope.advisors,
  });
  return Response.json({ ...report, label: range.label, scope: { canFilter: scope.canFilter, advisorId: scope.advisorId, advisors: scope.advisors, money }, goals: scope.canFilter ? goals : null } satisfies RealEstateResponse);
});

/** Metas de venta por mes, en pesos. */
export const PUT = withManager(async (session, req: Request) => {
  const body = await parseBody(req, goalsSchema);
  if (!body.ok) return body.response;
  const members = new Set((await listProjectMembers(session.organizationId)).map((member) => member.userId));
  const unknown = Object.keys(body.data.advisors).some((id) => !members.has(id));
  if (unknown) return apiError(422, "invalid_advisor", "Esa persona ya no está en el equipo. Vuelve a abrir la pantalla.");
  await saveRealEstateGoals(session.organizationId, body.data);
  return Response.json({ ok: true });
});

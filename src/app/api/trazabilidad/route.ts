import { withAuth } from "@/lib/api";
import { buildTrace, profitBy, projectRows, traceAlerts, NO_CLIENT, type TraceAlert, type TraceProfitGroup, type TraceProjectRow, type TraceReport } from "@/lib/trace-report";
import { loadFor, traceRequest } from "@/server/traceability/request";
import type { TraceSpendState } from "@/server/traceability/load";

export const dynamic = "force-dynamic";

export type TraceResponse = TraceReport & {
  period: { from: string; to: string; label: string; timezone: string };
  previous: { prospects: number; sales: number; contractedCents: number; collectedCents: number | null };
  alerts: TraceAlert[];
  projects: TraceProjectRow[] | null; profitByClient: TraceProfitGroup[]; profitByService: TraceProfitGroup[];
  spendState: TraceSpendState | null;
  scope: { canFilter: boolean; advisorId: string | null; advisors: { id: string; name: string }[]; money: boolean };
  updatedAt: string;
};

/** Del anuncio a la venta: totales, embudo, campañas, vendedores, rentabilidad y avisos. */
export const GET = withAuth(async (session, req: Request) => {
  const request = await traceRequest(session, new URL(req.url).searchParams);
  if (request instanceof Response) return request;
  const { range, filter, access, scope } = request;
  const before = { from: range.from - (range.to - range.from) - 1, to: range.from - 1 };
  const [current, previous] = await Promise.all([loadFor(session, request), loadFor(session, request, before, false)]);
  const report = buildTrace(current.facts, range, filter, access);
  const past = buildTrace(previous.facts, before, filter, { money: access.money, invest: false });
  const projects = current.facts.projects.filter((project) => (!filter.project || project.id === filter.project) && (!filter.client || project.contactId === filter.client));
  const rows = access.money ? projectRows(projects) : null;
  return Response.json({
    ...report,
    period: { from: new Date(range.from).toISOString(), to: new Date(range.to).toISOString(), label: request.label, timezone: request.timezone },
    previous: { prospects: past.totals.prospects, sales: past.totals.sales, contractedCents: past.totals.contractedCents, collectedCents: past.totals.collectedCents },
    alerts: traceAlerts(report, past, rows ?? [], access),
    projects: rows,
    profitByClient: rows ? profitBy(projects, (project) => project.client ?? NO_CLIENT) : [],
    profitByService: rows ? profitBy(projects, (project) => project.service ?? "Sin servicio") : [],
    spendState: access.invest ? current.spendState : null,
    scope: { canFilter: scope.canFilter, advisorId: scope.advisorId, advisors: scope.advisors, money: access.money },
    updatedAt: new Date().toISOString(),
  } satisfies TraceResponse);
});

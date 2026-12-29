import { apiError } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { z } from "zod";
import type { TraceFilter } from "@/lib/trace-report";
import { getBusinessSettings } from "@/server/business-settings";
import { resolveDashboardScope, type DashboardScope } from "@/server/dashboard/access";
import { dashboardRange } from "@/server/dashboard/metrics";
import { loadTrace } from "./load";

const text = (max: number) => z.string().trim().max(max).optional().transform((value) => value || undefined);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));
const paramsSchema = z.object({
  period: z.enum(["7d", "30d", "90d", "1y"]).default("30d"),
  desde: day.optional(), hasta: day.optional(),
  fuente: text(120), campana: text(400), cliente: text(255), producto: text(500), proyecto: text(255),
  modelo: z.enum(["adquisicion", "cierre"]).default("adquisicion"),
}).refine((value) => Boolean(value.desde) === Boolean(value.hasta) && (!value.desde || (value.desde <= value.hasta! && Date.parse(value.hasta!) - Date.parse(value.desde) <= 731 * 86_400_000)));

export type TraceRequest = {
  scope: DashboardScope; filter: TraceFilter; period: string; label: string; timezone: string;
  range: { from: number; to: number }; access: { money: boolean; invest: boolean };
};

/** Quién pregunta, qué período y qué filtros. Lo comparten el reporte y el detalle. */
export async function traceRequest(session: SessionContext, params: URLSearchParams): Promise<TraceRequest | Response> {
  const parsed = paramsSchema.safeParse(Object.fromEntries([...params].filter(([, value]) => value)));
  if (!parsed.success) return apiError(422, "invalid_filter", "Revisa las fechas y los filtros. El período puede ser de hasta dos años.");
  const scope = await resolveDashboardScope(session, params.get("asesor") || null);
  if (scope instanceof Response) return scope;
  const { desde, hasta, fuente, campana, cliente, producto, proyecto, modelo } = parsed.data;
  const period = desde ? `${desde}_${hasta}` : parsed.data.period;
  const { timezone } = await getBusinessSettings(session.organizationId);
  const { from, to, label } = dashboardRange(period, new Date(), timezone);
  const money = hasPermission(session.role, "finances:access");
  return {
    scope, period, label, timezone, range: { from: from.getTime(), to: to.getTime() },
    filter: { source: fuente, campaign: campana, client: cliente, product: producto, project: proyecto, model: modelo },
    // La inversión es de todo el negocio: con un asesor elegido no se puede repartir.
    access: { money, invest: money && !scope.advisorId },
  };
}

export const loadFor = (session: SessionContext, request: TraceRequest, range = request.range, invest = request.access.invest) =>
  loadTrace(session.organizationId, range, request.period, { advisorId: request.scope.advisorId, money: request.access.money, invest });

import { apiError, withAuth } from "@/lib/api";
import { TRACE_INDICATORS, traceRecords, type TraceIndicator } from "@/lib/trace-report";
import { loadFor, traceRequest } from "@/server/traceability/request";

export const dynamic = "force-dynamic";
const LIMIT = 500;

/** Los registros detrás de un indicador, con los mismos filtros que el reporte. */
export const GET = withAuth(async (session, req: Request) => {
  const params = new URL(req.url).searchParams;
  const indicator = params.get("indicador") ?? "";
  if (!Object.hasOwn(TRACE_INDICATORS, indicator)) return apiError(422, "invalid_indicator", "Ese indicador no existe.");
  const request = await traceRequest(session, params);
  if (request instanceof Response) return request;
  if (indicator === "cobros" && !request.access.money) return apiError(403, "forbidden", "No tienes permiso para ver los cobros.");
  const pick = (name: string) => params.get(name)?.slice(0, 400) || undefined;
  const { facts } = await loadFor(session, request);
  const records = traceRecords(facts, request.range, request.filter, indicator as TraceIndicator, { ad: pick("anuncio"), source: pick("grupo_fuente"), advisor: pick("grupo_asesor"), cohort: params.get("embudo") === "1" });
  return Response.json({ total: records.length, records: records.slice(0, LIMIT) });
});

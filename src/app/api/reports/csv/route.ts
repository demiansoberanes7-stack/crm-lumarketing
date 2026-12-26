import { withAdmin } from "@/lib/api";
import { stringifyCsv } from "@/lib/csv";
import { PERIODS, reportRows, type Period } from "@/lib/reports";
import { featureOn } from "@/server/features";
import { buildReport } from "@/server/reports";

export const dynamic = "force-dynamic";

export const GET = withAdmin(async (session, req: Request) => {
  if (!featureOn("reportes")) return new Response(null, { status: 404 });
  const asked = new URL(req.url).searchParams.get("periodo") ?? "";
  const report = await buildReport(session.organizationId, (asked in PERIODS ? asked : "semana") as Period);
  // La marca inicial hace que Excel lea bien los acentos.
  return new Response(`\uFEFF${stringifyCsv(reportRows(report))}`, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="reporte_${report.range.from}_${report.range.to}.csv"`, "cache-control": "no-store" } });
});

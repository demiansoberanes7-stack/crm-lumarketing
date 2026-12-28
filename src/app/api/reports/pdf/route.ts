import { withAdmin } from "@/lib/api";
import { PERIODS, type Period } from "@/lib/reports";
import { pdfResponse } from "@/server/documents/pdf";
import { featureOn } from "@/server/features";
import { reportDocument } from "@/server/report-pdf";
import { buildReport, reportConfig } from "@/server/reports";

export const dynamic = "force-dynamic";

/** El reporte en PDF, con las partes guardadas en «Qué lleva el reporte». */
export const GET = withAdmin(async (session, req: Request) => {
  if (!featureOn("reportes")) return new Response(null, { status: 404 });
  const asked = new URL(req.url).searchParams.get("periodo") ?? "";
  const [report, config] = await Promise.all([buildReport(session.organizationId, (asked in PERIODS ? asked : "semana") as Period), reportConfig(session.organizationId)]);
  const { bytes, filename } = await reportDocument(session.organizationId, report, config.layout);
  return pdfResponse(bytes, filename, true);
});

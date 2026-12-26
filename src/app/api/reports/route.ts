import { apiError, parseBody, withAdmin } from "@/lib/api";
import { PERIODS, reportConfigSchema, type Period } from "@/lib/reports";
import { listEmailAccounts } from "@/server/email/service";
import { featureOn } from "@/server/features";
import { buildReport, reportConfig, saveReportConfig } from "@/server/reports";

export const dynamic = "force-dynamic";

export const GET = withAdmin(async (session, req: Request) => {
  if (!featureOn("reportes")) return new Response(null, { status: 404 });
  const asked = new URL(req.url).searchParams.get("periodo") ?? "";
  const period = (asked in PERIODS ? asked : "semana") as Period;
  const [report, config, accounts] = await Promise.all([buildReport(session.organizationId, period), reportConfig(session.organizationId), listEmailAccounts(session.organizationId)]);
  return Response.json({ report, config, accounts: accounts.filter((a) => a.enabled).map(({ id, label, email }) => ({ id, label: label && label !== email ? `${label} (${email})` : email })) });
});

export const PUT = withAdmin(async (session, req: Request) => {
  if (!featureOn("reportes")) return new Response(null, { status: 404 });
  const body = await parseBody(req, reportConfigSchema);
  if (!body.ok) return body.response;
  if (await saveReportConfig(session.organizationId, body.data)) return apiError(404, "account", "Esa cuenta de correo ya no existe. Elige otra.");
  return Response.json({ config: body.data });
});

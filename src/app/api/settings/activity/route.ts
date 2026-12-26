import { apiError, withAdmin } from "@/lib/api";
import { auditFilterSchema, listAudit } from "@/server/audit/query";
import { auditEnabled } from "@/server/audit/flag";

export const dynamic = "force-dynamic";

export const GET = withAdmin(async (session, req: Request) => {
  if (!auditEnabled()) return new Response(null, { status: 404 });
  const params = Object.fromEntries([...new URL(req.url).searchParams].filter(([, value]) => value));
  const filter = auditFilterSchema.safeParse(params);
  if (!filter.success) return apiError(422, "invalid_filter", "Revisa los filtros.");
  return Response.json(await listAudit(session.organizationId, filter.data));
});

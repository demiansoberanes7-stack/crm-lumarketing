import { apiError, withAuth } from "@/lib/api";
import { contactExists } from "@/server/auth/advisor-scope";
import { computeHealth, healthHistory } from "@/server/client-health";
import { featureOn } from "@/server/features";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session, _req: Request, { params }: { params: Promise<{ id: string }> }) => {
  if (!featureOn("salud")) return new Response(null, { status: 404 });
  const { id } = await params;
  if (!(await contactExists(session, id))) return apiError(404, "not_found", "Cliente no encontrado");
  const [[health], history] = await Promise.all([computeHealth(session.organizationId, { contactId: id }), healthHistory(session.organizationId, id)]);
  return Response.json({ health: health ?? null, history });
});

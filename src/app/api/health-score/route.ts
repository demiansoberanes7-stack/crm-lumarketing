import { apiError, parseBody, withAuth } from "@/lib/api";
import { canManageTeam } from "@/lib/auth/team-roles";
import { healthConfigSchema } from "@/lib/client-health";
import { advisorId } from "@/server/auth/advisor-scope";
import { computeHealth, getHealthConfig, saveHealthConfig } from "@/server/client-health";
import { featureOn } from "@/server/features";

export const dynamic = "force-dynamic";

/** Clientes con su calificación. Un asesor recibe solo los suyos. */
export const GET = withAuth(async (session) => {
  if (!featureOn("salud")) return new Response(null, { status: 404 });
  const config = await getHealthConfig(session.organizationId);
  return Response.json({ config, clients: await computeHealth(session.organizationId, { advisorId: advisorId(session) }, config) });
});

export const PUT = withAuth(async (session, req: Request) => {
  if (!featureOn("salud")) return new Response(null, { status: 404 });
  if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración cambia cómo se califica.");
  const body = await parseBody(req, healthConfigSchema);
  if (!body.ok) return body.response;
  await saveHealthConfig(session.organizationId, body.data);
  return Response.json({ config: body.data });
});

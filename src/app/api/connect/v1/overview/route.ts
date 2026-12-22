import { authorizeConnectUserRequest, logConnectAudit } from "@/server/connect/user-auth";
import { getConnectOverview } from "@/server/connect/overview";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** GET /api/connect/v1/overview — resumen con API Key + clave de usuario. */
export async function GET(req: Request): Promise<Response> {
  const result = await authorizeConnectUserRequest(req);
  if (result instanceof Response) return result;
  const { auth, user } = result;
  const overview = await getConnectOverview(user);
  await logConnectAudit({
    organizationId: auth.organizationId,
    integrationId: auth.integrationId,
    method: "GET",
    endpoint: "/api/connect/v1/overview",
    statusCode: 200,
    detail: `user:${user.scope}`,
  });
  return Response.json(overview, { headers: NO_STORE });
}

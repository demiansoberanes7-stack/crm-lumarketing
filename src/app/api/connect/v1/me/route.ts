import { authorizeConnectUserRequest, logConnectAudit } from "@/server/connect/user-auth";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** GET /api/connect/v1/me — identidad y alcance del usuario CRM vinculado. */
export async function GET(req: Request): Promise<Response> {
  const result = await authorizeConnectUserRequest(req);
  if (result instanceof Response) return result;
  const { auth, user } = result;
  await logConnectAudit({
    organizationId: auth.organizationId,
    integrationId: auth.integrationId,
    method: "GET",
    endpoint: "/api/connect/v1/me",
    statusCode: 200,
    detail: `user:${user.scope}`,
  });
  return Response.json({
    user: {
      name: user.name,
      email: user.email,
      role: user.role,
      scope: user.scope,
    },
    permissions: [...auth.permissions],
    integration: { publicId: auth.integrationId, name: auth.integrationName },
    expiresAt: user.expiresAt.toISOString(),
  }, { headers: NO_STORE });
}

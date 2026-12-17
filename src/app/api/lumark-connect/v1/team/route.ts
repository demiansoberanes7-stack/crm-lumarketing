import { apiError } from "@/lib/api";
import { authorizeLumarkConnect } from "@/server/lumark-connect/authorize";
import { getLumarkConnectTeam } from "@/server/lumark-connect/service";

export const dynamic = "force-dynamic";

/** GET /api/lumark-connect/v1/team */
export async function GET(req: Request): Promise<Response> {
  const ctx = await authorizeLumarkConnect(req, "advisor.read");
  if (ctx instanceof Response) return ctx;
  try {
    const members = await getLumarkConnectTeam(ctx);
    return Response.json({ data: members });
  } catch {
    return apiError(500, "internal", "Error interno");
  }
}

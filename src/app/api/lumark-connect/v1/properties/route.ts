import { apiError } from "@/lib/api";
import { authorizeLumarkConnect } from "@/server/lumark-connect/authorize";
import { getLumarkConnectProperties } from "@/server/lumark-connect/service";

export const dynamic = "force-dynamic";

/** GET /api/lumark-connect/v1/properties */
export async function GET(req: Request): Promise<Response> {
  const ctx = await authorizeLumarkConnect(req, "property.read");
  if (ctx instanceof Response) return ctx;
  try {
    const properties = await getLumarkConnectProperties(ctx);
    return Response.json({ data: properties });
  } catch {
    return apiError(500, "internal", "Error interno");
  }
}

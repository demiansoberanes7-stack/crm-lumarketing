import { authorizeGlobalChannel } from "@/server/global-channel/authorize";
import { globalTeam } from "@/server/global-channel/inventory";

export const dynamic = "force-dynamic";

/** GET /api/lumark-connect/v1/team */
export async function GET(req: Request): Promise<Response> {
  const ctx = await authorizeGlobalChannel(req);
  if (ctx instanceof Response) return ctx;
  return Response.json({ ok: true, data: await globalTeam(ctx.channel) }, { headers: { "cache-control": "no-store" } });
}

import { socialRoute } from "@/server/social/http";
import { retrySocialPost } from "@/server/social/service";

export const dynamic = "force-dynamic";

/** Vuelve a mandar solo lo que falló. */
export const POST = socialRoute(async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) =>
  retrySocialPost(session, (await ctx.params).id));

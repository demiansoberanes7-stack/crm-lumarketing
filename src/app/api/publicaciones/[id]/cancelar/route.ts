import { socialRoute } from "@/server/social/http";
import { cancelSocialPost } from "@/server/social/service";

export const dynamic = "force-dynamic";

/** Quita la programación y la deja como borrador. */
export const POST = socialRoute(async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) =>
  cancelSocialPost(session, (await ctx.params).id));

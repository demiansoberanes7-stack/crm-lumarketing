import { parseBody } from "@/lib/api";
import { socialPostSchema } from "@/lib/social-posts";
import { socialRoute } from "@/server/social/http";
import { deleteSocialPost, updateSocialPost } from "@/server/social/service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = socialRoute(async (session, req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, socialPostSchema);
  return body.ok ? updateSocialPost(session, id, body.data) : body.response;
});

export const DELETE = socialRoute(async (session, _req: Request, ctx: Ctx) => deleteSocialPost(session, (await ctx.params).id));

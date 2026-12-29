import { z } from "zod";
import { parseBody } from "@/lib/api";
import { socialPostSchema } from "@/lib/social-posts";
import { socialRoute } from "@/server/social/http";
import { reuseSocialPost } from "@/server/social/service";

export const dynamic = "force-dynamic";

const schema = z.object({ requestKey: socialPostSchema.shape.requestKey });

/** Copia una publicación en un borrador nuevo. */
export const POST = socialRoute(async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  return Response.json({ id: await reuseSocialPost(session, (await ctx.params).id, body.data.requestKey) }, { status: 201 });
});

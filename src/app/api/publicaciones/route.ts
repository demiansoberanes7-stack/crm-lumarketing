import { parseBody } from "@/lib/api";
import { socialPostSchema } from "@/lib/social-posts";
import { socialRoute } from "@/server/social/http";
import { createSocialPost, getSocialBoard } from "@/server/social/service";

export const dynamic = "force-dynamic";

export const GET = socialRoute(async (session, _req: Request) => getSocialBoard(session));

export const POST = socialRoute(async (session, req: Request) => {
  const body = await parseBody(req, socialPostSchema);
  if (!body.ok) return body.response;
  return Response.json({ id: await createSocialPost(session, body.data) }, { status: 201 });
});

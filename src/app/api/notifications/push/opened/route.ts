import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { withPush } from "@/server/notifications/push-http";
import { markPushOpened } from "@/server/notifications/push";

export const POST = withPush(withAuth(async (session, req: Request) => {
  const body = await parseBody(req, z.object({ id: z.string().min(1).max(255) }));
  if (!body.ok) return body.response;
  await markPushOpened(session, body.data.id);
  return Response.json({ ok: true });
}));

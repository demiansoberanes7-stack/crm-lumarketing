import { z } from "zod";
import { parseBody } from "@/lib/api";
import { withOperator } from "@/server/saas/http";
import { setSuspended } from "@/server/saas/service";

export const dynamic = "force-dynamic";

export const POST = withOperator(async (session, req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const body = await parseBody(req, z.object({ suspended: z.boolean() }).strict());
  if (!body.ok) return body.response;
  await setSuspended(session.userId, (await params).id, body.data.suspended);
  return Response.json({ ok: true });
});

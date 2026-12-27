import { parseBody } from "@/lib/api";
import { planSchema } from "@/lib/saas";
import { withOperator } from "@/server/saas/http";
import { createPlan } from "@/server/saas/service";

export const dynamic = "force-dynamic";

export const POST = withOperator(async (session, req: Request) => {
  const body = await parseBody(req, planSchema);
  if (!body.ok) return body.response;
  return Response.json({ id: await createPlan(session.userId, body.data) }, { status: 201 });
});

import { parseBody } from "@/lib/api";
import { planSchema } from "@/lib/saas";
import { withOperator } from "@/server/saas/http";
import { deletePlan, updatePlan } from "@/server/saas/service";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export const PUT = withOperator(async (session, req: Request, { params }: Context) => {
  const body = await parseBody(req, planSchema);
  if (!body.ok) return body.response;
  await updatePlan(session.userId, (await params).id, body.data);
  return Response.json({ ok: true });
});

export const DELETE = withOperator(async (session, _req: Request, { params }: Context) => {
  await deletePlan(session.userId, (await params).id);
  return Response.json({ ok: true });
});

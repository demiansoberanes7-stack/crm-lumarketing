import { parseBody } from "@/lib/api";
import { subscriptionSchema } from "@/lib/saas";
import { withOperator } from "@/server/saas/http";
import { setSubscription } from "@/server/saas/service";

export const dynamic = "force-dynamic";

/** Pone o cambia el plan de un negocio. */
export const PUT = withOperator(async (session, req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const body = await parseBody(req, subscriptionSchema);
  if (!body.ok) return body.response;
  await setSubscription(session.userId, (await params).id, body.data);
  return Response.json({ ok: true });
});

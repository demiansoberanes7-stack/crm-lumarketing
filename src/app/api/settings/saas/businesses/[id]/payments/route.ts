import { parseBody } from "@/lib/api";
import { paymentSchema } from "@/lib/saas";
import { withOperator } from "@/server/saas/http";
import { recordPayment } from "@/server/saas/service";

export const dynamic = "force-dynamic";

/** Anota un pago que ya se recibió. No cobra nada. */
export const POST = withOperator(async (session, req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const body = await parseBody(req, paymentSchema);
  if (!body.ok) return body.response;
  return Response.json(await recordPayment(session.userId, (await params).id, body.data), { status: 201 });
});

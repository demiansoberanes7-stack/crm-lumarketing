import { withOperator } from "@/server/saas/http";
import { voidPayment } from "@/server/saas/service";

export const dynamic = "force-dynamic";

/** Anula el último pago de un negocio; queda en el historial. */
export const DELETE = withOperator(async (session, _req: Request, { params }: { params: Promise<{ id: string }> }) => {
  await voidPayment(session.userId, (await params).id);
  return Response.json({ ok: true });
});

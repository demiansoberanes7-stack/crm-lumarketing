import { advisorId, canAccess } from "@/server/auth/advisor-scope";
import type { SessionContext } from "@/lib/auth/session";
import { publicMessage } from "@/lib/public-error";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { SERVICE_ORDER_STATUSES } from "@/lib/service-order";
import { getServiceOrder, updateServiceOrderStatus } from "@/server/service-orders/service";

export const dynamic = "force-dynamic";

/** Una orden es de quien lleva su proyecto; las que no tienen proyecto, de administración. */
async function canSee(session: SessionContext, projectId: string | null): Promise<boolean> {
  return !advisorId(session) || (projectId !== null && await canAccess(session, "project", projectId));
}

/** GET — detalle de una orden de servicio con su bitácora de estados. */
export const GET = withAuth(async (session, _req: Request, { params }) => {
  const { id } = await params;
  const order = await getServiceOrder(session.organizationId, id);
  if (!order || !(await canSee(session, order.projectId))) return apiError(404, "not_found", "Orden de servicio no encontrada");
  return Response.json({ order });
});

const patchSchema = z.object({ status: z.enum(SERVICE_ORDER_STATUSES) });

/** PATCH — cambiar el estado de la orden (valida transición, deja bitácora). */
export const PATCH = withAuth(async (session, req: Request, { params }) => {
  const { id } = await params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const order = await getServiceOrder(session.organizationId, id);
  if (!order || !(await canSee(session, order.projectId))) return apiError(404, "not_found", "Orden de servicio no encontrada");
  try {
    await updateServiceOrderStatus(session.organizationId, id, body.data.status, session.userId);
    return Response.json({ ok: true });
  } catch (err) {
    return apiError(400, "service_order_status_failed", publicMessage(err, "No se pudo cambiar el estado de la orden."));
  }
});

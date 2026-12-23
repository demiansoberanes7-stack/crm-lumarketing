import { canAccess } from "@/server/auth/advisor-scope";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { changeQuoteStatus } from "@/server/quotes/service";

export const dynamic = "force-dynamic";

const schema = z.object({
  status: z.enum(["accepted", "rejected"]),
});

/** POST — cambiar estado de cotización a aceptada o rechazada */
export const POST = withPermission("quotes:access", async (session, req: Request, { params }) => {
  const { id } = await params;
  if (!(await canAccess(session, "quote", id))) return apiError(404, "not_found", "Cotización no encontrada");
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;

  try {
    await changeQuoteStatus(session.organizationId, id, body.data.status, {
      actorUserId: session.userId,
    });
    return Response.json({ ok: true });
  } catch (err) {
    // Mensajes de negocio (Error plano) se muestran tal cual; errores de
    // base de datos o desconocidos se reenvían a withAuth para que queden
    // registrados como diagnóstico y nunca se filtre SQL al cliente.
    if (err instanceof Error && err.constructor === Error) {
      return apiError(400, "status_change_failed", err.message);
    }
    throw err;
  }
});

import { apiError, withAuth } from "@/lib/api";
import { puede } from "@/server/permisos/policy";
import { removeParteFromProperty } from "@/server/partes/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; parteId: string }> };

export const DELETE = withAuth(async (session, _req: Request, { params }: Context) => {
  if (!puede(session, "asignar", "propiedad")) {
    return apiError(403, "forbidden", "Solo un administrador puede retirar titulares");
  }
  const { id, parteId } = await params;
  const removed = await removeParteFromProperty(session.organizationId, id, parteId);
  if (!removed) return apiError(404, "not_found", "Titular no encontrado");
  return Response.json({ ok: true });
});

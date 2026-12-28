import { apiError, withPermission } from "@/lib/api";
import { expedienteExists, listUnlinkedPayments } from "@/server/expedientes/balance";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** GET — pagos de Contabilidad que pueden ser el ingreso de esta negociación. */
export const GET = withPermission("finances:access", async (session, _req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  if (!(await expedienteExists(session.organizationId, id))) return apiError(404, "not_found", "Expediente no encontrado");
  return Response.json({ ingresos: await listUnlinkedPayments(session.organizationId) });
});

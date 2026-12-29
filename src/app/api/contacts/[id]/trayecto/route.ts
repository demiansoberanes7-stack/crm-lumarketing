import { apiError, withPermission } from "@/lib/api";
import { hasPermission } from "@/lib/auth/permissions";
import { contactExists } from "@/server/auth/advisor-scope";
import { contactJourney } from "@/server/traceability/journey";

export const dynamic = "force-dynamic";

/** De dónde vino el contacto y todo lo que ha pasado con él. Un asesor solo consulta los suyos. */
export const GET = withPermission("contacts:access", async (session, _req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  if (!(await contactExists(session, id))) return apiError(404, "not_found", "Contacto no encontrado");
  return Response.json(await contactJourney(session.organizationId, id, hasPermission(session.role, "finances:access")));
});

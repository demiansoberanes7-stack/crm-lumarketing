import { apiError, withPermission } from "@/lib/api";
import { contactExists } from "@/server/auth/advisor-scope";
import { getClosing, voidClosing } from "@/server/closings/service";

export const dynamic = "force-dynamic";

/** Quitar un cierre registrado por error: deja de contar y queda guardado quién lo quitó. */
export const DELETE = withPermission("contacts:access", async (session, _req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const closing = await getClosing(session.organizationId, id);
  if (!closing || closing.voidedAt || !(await contactExists(session, closing.contactId))) return apiError(404, "not_found", "Cierre no encontrado");
  await voidClosing(session.organizationId, session.userId, id);
  return Response.json({ ok: true });
});

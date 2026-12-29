import { apiError, withAdmin } from "@/lib/api";
import { resolveApplication } from "@/server/catalog/advisor-applications";

export const dynamic = "force-dynamic";

/** Descarta una solicitud. Aceptarla es crear la cuenta en `POST /api/settings/team`. */
export const DELETE = withAdmin(async (session, _req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const done = await resolveApplication(session.organizationId, (await params).id, "descartada", session.userId);
  return done ? Response.json({ ok: true }) : apiError(404, "not_found", "Esa solicitud ya no está pendiente.");
});

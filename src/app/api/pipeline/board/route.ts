import { withPermission } from "@/lib/api";
import { getBranding } from "@/server/branding";
import { getInmobiliarioBoard } from "@/server/pipeline-inmobiliario/service";

export const dynamic = "force-dynamic";

/** Datos completos del kanban inmobiliario, ya filtrados por tenant y asesor. */
export const GET = withPermission("prospectos", "view",async (session) => {
  const [{ currency }, board] = await Promise.all([
    getBranding(session.organizationId),
    getInmobiliarioBoard(session),
  ]);
  return Response.json({ currency, ...board });
});

import { z } from "zod";
import { parseBody, withAdmin } from "@/lib/api";
import { getInventoryLanding, saveInventoryLanding } from "@/server/catalog/inventory-landing";

export const dynamic = "force-dynamic";

/** Publica o apaga la landing del inventario del negocio de la sesión. */
export const PATCH = withAdmin(async (session, req: Request) => {
  const body = await parseBody(req, z.object({ enabled: z.boolean() }));
  if (!body.ok) return body.response;
  await saveInventoryLanding(session.organizationId, body.data.enabled);
  const { path } = await getInventoryLanding(session.organizationId);
  return Response.json({ enabled: body.data.enabled, path });
});

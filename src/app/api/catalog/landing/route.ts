import { z } from "zod";
import { parseBody, withAdmin } from "@/lib/api";
import { getInventoryLanding, saveInventoryLanding } from "@/server/catalog/inventory-landing";

export const dynamic = "force-dynamic";

const schema = z.object({ enabled: z.boolean().optional(), submissions: z.boolean().optional() })
  .refine((value) => value.enabled !== undefined || value.submissions !== undefined, "Falta qué cambiar");

/** Enciende o apaga la landing del inventario, y si recibe propiedades del público. */
export const PATCH = withAdmin(async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  await saveInventoryLanding(session.organizationId, body.data);
  return Response.json(await getInventoryLanding(session.organizationId));
});

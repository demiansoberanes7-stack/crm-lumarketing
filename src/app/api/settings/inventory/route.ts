import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { INVENTORY_MODES } from "@/lib/inventory-settings";
import { getInventoryMode, saveInventoryMode } from "@/server/catalog/inventory-settings";

export const dynamic = "force-dynamic";

export const GET = withOwner(async (session) => {
  return Response.json({ mode: await getInventoryMode(session.organizationId) });
});

export const PATCH = withOwner(async (session, req: Request) => {
  if (session.role !== "owner") return apiError(403, "forbidden", "Solo el propietario puede configurar el inventario.");
  const body = await parseBody(req, z.object({ mode: z.enum(INVENTORY_MODES) }));
  if (!body.ok) return body.response;
  await saveInventoryMode(session.organizationId, body.data.mode);
  return Response.json({ ok: true, mode: body.data.mode });
});

import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { FREE_FLYER_NAME_MAX, freeFlyerSheetSchema } from "@/lib/flyer/free";
import { deleteFreeFlyer, updateFreeFlyer } from "@/server/flyers/free";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const NOT_FOUND = "El volante ya no existe.";

const schema = z.object({ name: z.string().trim().min(1).max(FREE_FLYER_NAME_MAX), designs: freeFlyerSheetSchema });

export const PUT = withPermission("catalog:access", async (session, req: Request, ctx: Ctx) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  const flyer = await updateFreeFlyer(session, (await ctx.params).id, body.data);
  return flyer ? Response.json({ flyer }) : apiError(404, "not_found", NOT_FOUND);
});

export const DELETE = withPermission("catalog:access", async (session, _req: Request, ctx: Ctx) => {
  return (await deleteFreeFlyer(session, (await ctx.params).id)) ? Response.json({ ok: true }) : apiError(404, "not_found", NOT_FOUND);
});

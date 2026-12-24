import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { canManageTeam } from "@/lib/auth/team-roles";
import { flyerStyleSchema, FLYER_TEMPLATE_NAME_MAX } from "@/lib/flyer/model";
import { deleteFlyerTemplate, updateFlyerTemplate } from "@/server/catalog/flyers";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const NOT_FOUND = "La plantilla no existe o la creó otra persona.";

const schema = z.object({
  name: z.string().trim().min(1).max(FLYER_TEMPLATE_NAME_MAX).optional(),
  style: flyerStyleSchema.optional(),
  isDefault: z.boolean().optional(),
});

export const PATCH = withPermission("catalog:access", async (session, req: Request, ctx: Ctx) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  if (body.data.isDefault !== undefined && !canManageTeam(session.role)) {
    return apiError(403, "forbidden", "Solo administración elige la plantilla predeterminada.");
  }
  const template = await updateFlyerTemplate(session, (await ctx.params).id, body.data);
  return template ? Response.json({ template }) : apiError(404, "not_found", NOT_FOUND);
});

export const DELETE = withPermission("catalog:access", async (session, _req: Request, ctx: Ctx) => {
  return (await deleteFlyerTemplate(session, (await ctx.params).id))
    ? Response.json({ ok: true })
    : apiError(404, "not_found", NOT_FOUND);
});

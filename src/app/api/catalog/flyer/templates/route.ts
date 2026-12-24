import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { canManageTeam } from "@/lib/auth/team-roles";
import { flyerStyleSchema, FLYER_TEMPLATE_NAME_MAX } from "@/lib/flyer/model";
import { createFlyerTemplate } from "@/server/catalog/flyers";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().min(1).max(FLYER_TEMPLATE_NAME_MAX),
  style: flyerStyleSchema,
  isDefault: z.boolean().default(false),
});

export const POST = withPermission("catalog:access", async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  if (body.data.isDefault && !canManageTeam(session.role)) {
    return apiError(403, "forbidden", "Solo administración elige la plantilla predeterminada.");
  }
  return Response.json({ template: await createFlyerTemplate(session, body.data) }, { status: 201 });
});

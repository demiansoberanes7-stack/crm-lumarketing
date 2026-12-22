import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { assignMemberRole } from "@/server/permisos/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ userId: string }> };

const roleSchema = z.object({ role: z.enum(["administrador", "asesor"]) }).strict();

export const PATCH = withPermission("roles", "assign", async (session, req: Request, ctx: Context) => {
  const { userId } = await ctx.params;
  const body = await parseBody(req, roleSchema);
  if (!body.ok) return body.response;
  const result = await assignMemberRole(session.organizationId, session, userId, body.data.role);
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, changed: result.changed, role: result.role });
});

import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { setMemberSuspension } from "@/server/permisos/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ userId: string }> };

const statusSchema = z
  .object({
    suspended: z.boolean(),
    reason: z.string().trim().max(500).default(""),
  })
  .strict();

export const PATCH = withPermission("roles", "assign", async (session, req: Request, ctx: Context) => {
  const { userId } = await ctx.params;
  const body = await parseBody(req, statusSchema);
  if (!body.ok) return body.response;
  const result = await setMemberSuspension(
    session.organizationId,
    session,
    userId,
    body.data.suspended,
    body.data.reason,
  );
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({
    ok: true,
    changed: result.changed,
    suspended: result.suspended,
  });
});

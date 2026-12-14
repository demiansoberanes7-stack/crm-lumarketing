import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { payDebt } from "@/server/finances/debts";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

const schema = z.object({
  amount: z.number().int().positive(),
  method: z.string().trim().min(1).max(50).default("transferencia"),
  notes: z.string().max(4000).nullable().optional(),
  requestId: z.string().trim().min(1).max(255),
});

export const POST = withPermission("finances:access", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  const result = await payDebt({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    debtId: id,
    ...body.data,
  });
  if (!result.ok) {
    const status = result.code === "not_found" ? 404 : result.code === "amount_too_large" ? 422 : 409;
    return apiError(status, result.code, result.message);
  }
  return Response.json(result, { status: 201 });
});

import { withOwnRecord } from "@/server/auth/advisor-scope";
import { apiError } from "@/lib/api";
import { getPropertyOffer } from "@/server/offers/service";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

export const GET = withOwnRecord("offer", "Oferta no encontrada.", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const offer = await getPropertyOffer(session.organizationId, id);
  if (!offer) return apiError(404, "not_found", "Oferta no encontrada.");
  return Response.json({ offer });
});

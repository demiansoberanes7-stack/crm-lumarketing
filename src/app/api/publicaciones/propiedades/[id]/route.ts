import { socialRoute } from "@/server/social/http";
import { socialProposal } from "@/server/social/service";

export const dynamic = "force-dynamic";

/** Texto, enlace y fotos que se proponen para una propiedad. */
export const GET = socialRoute(async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) =>
  socialProposal(session, (await ctx.params).id));

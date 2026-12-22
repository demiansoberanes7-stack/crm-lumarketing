import { readLimitedBody } from "@/lib/http/body";
import { countSiteClick, publicSiteRoute, siteOptions } from "@/server/global-channel/site";

export const dynamic = "force-dynamic";

/** POST /api/lumark-connect/v1/site/clicks: el cuerpo es el id del artículo, en texto. */
export const POST = publicSiteRoute({ name: "click", perVisitor: 60, shared: 600 }, async (req, ctx) => {
  const id = await readLimitedBody(req, 255);
  if (id) await countSiteClick(ctx, id.trim());
  return new Response(null, { status: 204 });
});

export const OPTIONS = siteOptions;

import { publicSiteRoute, siteOptions, siteView } from "@/server/global-channel/site";

export const dynamic = "force-dynamic";

/** GET /api/lumark-connect/v1/site: lo que muestra la página pública, sin credenciales. */
export const GET = publicSiteRoute({ name: "view", perVisitor: 60, shared: 1200 }, async (_req, ctx) =>
  Response.json(await siteView(ctx), { headers: { "cache-control": "no-store" } })
);

export const OPTIONS = siteOptions;

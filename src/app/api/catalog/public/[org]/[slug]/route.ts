import { apiError } from "@/lib/api";
import { parseAdvisorPortalPath } from "@/lib/advisor-portal";
import { ensureAdvisorCatalogSchema } from "@/server/advisor-catalog/schema";
import { resolveAdvisorCatalog } from "@/server/advisor-catalog/resolve";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ org: string; slug: string }> }
) {
  await ensureAdvisorCatalogSchema();
  const { org, slug } = await context.params;
  const parsed = parseAdvisorPortalPath(`${org}--${slug}`);
  if (!parsed || parsed.organizationId !== org) {
    return apiError(404, "catalog_not_found", "El catálogo solicitado no existe.");
  }

  const url = new URL(req.url);
  const embedToken = url.searchParams.get("embed");
  const landingSlug = url.searchParams.get("landing");
  const result = await resolveAdvisorCatalog({
    organizationId: parsed.organizationId,
    slug: parsed.slug,
    mode: embedToken ? "embed" : landingSlug ? "landing" : "public",
    embedToken,
    referer: req.headers.get("referer"),
    landingSlug,
  });

  if (!result.ok) return apiError(result.status, result.code, result.message);

  const headers = new Headers({
    "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
    ETag: result.snapshot.etag,
  });
  if (req.headers.get("if-none-match") === result.snapshot.etag) {
    return new Response(null, { status: 304, headers });
  }
  return Response.json(result.snapshot, { headers });
}

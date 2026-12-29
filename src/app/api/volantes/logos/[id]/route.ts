import { apiError, withPermission } from "@/lib/api";
import { BUSINESS_LOGO_ID } from "@/lib/flyer/model";
import { readFlyerLogo } from "@/server/flyers/logo";

export const dynamic = "force-dynamic";

/** El logo de la empresa (`empresa`) o uno subido para volantes, ya sin márgenes. */
export const GET = withPermission("catalog:access", async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const bytes = await readFlyerLogo(session.organizationId, id);
  if (!bytes) return apiError(404, "not_found", "El logo ya no existe.");
  // El de la empresa puede cambiar en cualquier momento; los subidos, no.
  const cache = id === BUSINESS_LOGO_ID ? "private, no-cache" : "private, max-age=86400";
  return new Response(new Uint8Array(bytes), { headers: { "content-type": "image/png", "cache-control": cache, "x-content-type-options": "nosniff" } });
});

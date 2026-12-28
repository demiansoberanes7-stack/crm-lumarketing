import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { checkRateLimit } from "@/lib/rate-limit";
import { LinkImportError, linkFailureMessage, readLinkListing } from "@/server/catalog/link-import";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ url: z.string().trim().min(1).max(2048) });

/** POST — leer un anuncio. No guarda nada: la persona revisa los datos en el formulario. */
export const POST = withPermission("catalog:access", async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  if (!checkRateLimit(`catalog-link:${session.userId}`, { windowMs: 10 * 60_000, max: 20 }).allowed) {
    return apiError(429, "rate_limited", "Leíste muchos links seguidos. Espera unos minutos.");
  }
  try {
    return Response.json({ listing: await readLinkListing(body.data.url) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof LinkImportError) return apiError(422, `link_${error.code}`, linkFailureMessage(error.code));
    throw error;
  }
});

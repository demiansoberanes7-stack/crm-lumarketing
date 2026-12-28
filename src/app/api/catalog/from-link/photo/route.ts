import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { checkRateLimit } from "@/lib/rate-limit";
import { LinkImportError, linkFailureMessage, readLinkPhoto } from "@/server/catalog/link-import";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ url: z.string().trim().min(1).max(2048) });

/**
 * POST — traer una foto del anuncio. El navegador no puede leerla del otro sitio,
 * y la necesita para recortarla y mostrarla antes de guardar.
 */
export const POST = withPermission("catalog:access", async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  if (!checkRateLimit(`catalog-link-photo:${session.userId}`, { windowMs: 10 * 60_000, max: 300 }).allowed) {
    return apiError(429, "rate_limited", "Trajiste muchas fotos seguidas. Espera unos minutos.");
  }
  try {
    const { bytes, image } = await readLinkPhoto(body.data.url);
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": image.mime, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "attachment" },
    });
  } catch (error) {
    if (error instanceof LinkImportError) return apiError(422, `link_${error.code}`, linkFailureMessage(error.code));
    throw error;
  }
});

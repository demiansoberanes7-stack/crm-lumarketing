import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { resolveGoogleMapsLocationUrl } from "@/server/catalog/google-maps-url";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ url: z.string().trim().min(1).max(2048) });

export const POST = withPermission("catalog:access", async (_session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  try {
    const location = await resolveGoogleMapsLocationUrl(body.data.url);
    if (!location) return apiError(422, "invalid_google_maps_url", "No pude leer la ubicación. Verifica que el enlace sea de Google Maps y prueba con su dirección completa.");
    return Response.json({ location }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return apiError(502, "google_maps_unavailable", "No pude resolver el enlace de Google Maps. Puedes pegar la dirección completa o llenar los campos manualmente.");
  }
});

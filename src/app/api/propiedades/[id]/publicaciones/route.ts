import { apiError, parseBody, withAuth } from "@/lib/api";
import { puede } from "@/server/permisos/policy";
import { createPropertyListing } from "@/server/propiedades/service";
import { createPropertyListingSchema } from "@/server/propiedades/schema";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Añade una oferta independiente al mismo inmueble físico. */
export const POST = withAuth(async (session, req: Request, { params }: Context) => {
  if (!puede(session, "crear", "propiedad")) {
    return apiError(403, "forbidden", "Solo un administrador puede crear publicaciones");
  }
  const { id: propertyId } = await params;
  const body = await parseBody(req, createPropertyListingSchema);
  if (!body.ok) return body.response;
  const result = await createPropertyListing(session.organizationId, propertyId, body.data);
  if (!result.ok) {
    if (result.code === "not_found") {
      return apiError(404, "not_found", "Propiedad no encontrada");
    }
    return apiError(409, "listing_conflict", "Ya existe una publicación abierta de esa operación");
  }
  return Response.json({ ok: true, listingId: result.id }, { status: 201 });
});

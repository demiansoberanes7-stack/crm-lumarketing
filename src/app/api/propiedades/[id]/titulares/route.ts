import { apiError, parseBody, withAuth } from "@/lib/api";
import { puede } from "@/server/permisos/policy";
import { canEditProperty } from "@/server/propiedades/service";
import {
  assignParteToProperty,
  listPropertyOwners,
} from "@/server/partes/service";
import { assignParteSchema } from "@/server/partes/schema";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = withAuth(async (session, _req: Request, { params }: Context) => {
  const { id } = await params;
  if (!(await canEditProperty(session.organizationId, session, id))) {
    return apiError(404, "not_found", "Propiedad no encontrada");
  }
  const owners = await listPropertyOwners(session.organizationId, id);
  if (!owners) return apiError(404, "not_found", "Propiedad no encontrada");
  return Response.json({ owners });
});

export const POST = withAuth(async (session, req: Request, { params }: Context) => {
  if (!puede(session, "asignar", "propiedad")) {
    return apiError(403, "forbidden", "Solo un administrador puede titular propiedades");
  }
  const { id } = await params;
  const body = await parseBody(req, assignParteSchema);
  if (!body.ok) return body.response;
  const result = await assignParteToProperty({
    organizationId: session.organizationId,
    propertyId: id,
    parteId: body.data.parteId,
    userId: session.userId,
    ownershipPercent: body.data.ownershipPercent ?? null,
    validFrom: body.data.validFrom ?? null,
    validTo: body.data.validTo ?? null,
  });
  if (!result.ok) {
    return apiError(
      result.code === "property_not_found" ? 404 : 422,
      result.code,
      result.code === "property_not_found"
        ? "Propiedad no encontrada"
        : "La parte debe pertenecer a esta organización"
    );
  }
  return Response.json(
    { ok: true, assignmentId: result.id, created: result.created },
    { status: result.created ? 201 : 200 }
  );
});

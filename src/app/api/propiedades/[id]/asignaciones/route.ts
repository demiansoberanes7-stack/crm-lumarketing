import { apiError, parseBody, withAuth } from "@/lib/api";
import { puede } from "@/server/permisos/policy";
import {
  assignPropertyToAdvisor,
  listPropertyAssignments,
} from "@/server/propiedades/service";
import { z } from "zod";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

const assignSchema = z.object({ userId: z.string().trim().min(1).max(255) }).strict();

export const GET = withAuth(async (session, _req: Request, { params }: Context) => {
  if (!puede(session, "ver", "propiedad")) {
    return apiError(403, "forbidden", "Solo un administrador puede consultar el historial");
  }
  const { id } = await params;
  const assignments = await listPropertyAssignments(session.organizationId, id);
  if (!assignments) return apiError(404, "not_found", "Propiedad no encontrada");
  return Response.json({ assignments });
});

export const POST = withAuth(async (session, req: Request, { params }: Context) => {
  if (!puede(session, "asignar", "propiedad")) {
    return apiError(403, "forbidden", "Solo un administrador puede asignar asesores");
  }
  const { id } = await params;
  const body = await parseBody(req, assignSchema);
  if (!body.ok) return body.response;
  const result = await assignPropertyToAdvisor({
    organizationId: session.organizationId,
    propertyId: id,
    advisorUserId: body.data.userId,
    assignedByUserId: session.userId,
  });
  if (!result.ok) {
    return apiError(
      result.code === "not_found" ? 404 : 422,
      result.code,
      result.code === "not_found"
        ? "Propiedad no encontrada"
        : "El asesor debe pertenecer a esta organización"
    );
  }
  return Response.json(
    { ok: true, assignmentId: result.id, created: result.created },
    { status: result.created ? 201 : 200 }
  );
});

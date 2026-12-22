import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { puede } from "@/server/permisos/policy";
import { transitionPropertyListing } from "@/server/propiedades/service";
import { LISTING_STATUSES } from "@/server/propiedades/transitions";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const bodySchema = z
  .object({
    expectedStatus: z.enum(LISTING_STATUSES),
    status: z.enum(LISTING_STATUSES),
    reason: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const PATCH = withPermission("propiedades", "edit",async (session, req: Request, { params }: Context) => {
  if (!puede(session, "editar", "propiedad")) {
    return apiError(403, "forbidden", "Solo un administrador puede cambiar publicaciones");
  }
  const { id } = await params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const result = await transitionPropertyListing({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    listingId: id,
    expectedStatus: body.data.expectedStatus,
    nextStatus: body.data.status,
    reason: body.data.reason,
  });
  if (result.ok) return Response.json({ ok: true });

  if (result.code === "not_found") {
    return apiError(404, "not_found", "Publicación no encontrada");
  }
  if (result.code === "stale_status") {
    return apiError(409, "state_conflict", "La publicación cambió; vuelve a cargarla");
  }
  if (result.code === "duplicate_open_listing") {
    return apiError(409, "listing_conflict", "Ya hay una publicación abierta de esa operación");
  }
  if (result.code === "contract_required") {
    return apiError(409, "contract_required", "Activa primero el contrato de renta");
  }
  if (result.code === "reason_required") {
    return apiError(422, "reason_required", "Escribe el motivo para reabrir la publicación");
  }
  if (result.code === "operation_mismatch") {
    return apiError(422, "operation_mismatch", "El estado no corresponde a la operación");
  }
  return apiError(422, "invalid_transition", "Transición de estado no permitida");
});

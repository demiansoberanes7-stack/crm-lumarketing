import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { createExpediente, listExpedientes, validateIdempotencyKey } from "@/server/expedientes/service";

export const dynamic = "force-dynamic";

export const GET = withPermission("expedientes", "view",async (session) => {
  if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
  const expedientes = await listExpedientes(session.organizationId, session);
  return Response.json({ expedientes });
});

export const POST = withPermission("expedientes", "create",async (session, req: Request) => {
  const rol = normalizarRol(session.role);
  if (!rol) return apiError(403, "forbidden", "Sin permiso");
  const parsed = await parseBody(
    req,
    z.object({
      scope: z.enum(["propiedad", "cliente", "contrato"]).default("propiedad"),
      title: z.string().trim().min(1).max(255),
      propertyId: z.string().nullable().optional(),
      contractId: z.string().nullable().optional(),
      contactId: z.string().nullable().optional(),
      advisorUserId: z.string().nullable().optional(),
    })
  );
  if (!parsed.ok) return parsed.response;
  const idempotencyKey = validateIdempotencyKey(req.headers.get("Idempotency-Key"));
  if (!idempotencyKey) return apiError(422, "invalid_idempotency_key", "Falta una clave de idempotencia válida");

  const result = await createExpediente(session.organizationId, session, {
    ...parsed.data,
    advisorUserId: rol === "asesor" ? session.userId : parsed.data.advisorUserId ?? session.userId,
    idempotencyKey,
  });
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, id: result.id, replayed: result.replayed }, { status: result.replayed ? 200 : 201 });
});

import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { normalizarRol } from "@/server/permisos/policy";
import { createExpediente, listExpedientes } from "@/server/expedientes/service";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
  const expedientes = await listExpedientes(session.organizationId, session);
  return Response.json({ expedientes });
});

export const POST = withAuth(async (session, req: Request) => {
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

  const advisorUserId =
    rol === "asesor" ? session.userId : parsed.data.advisorUserId ?? session.userId;

  const id = await createExpediente(session.organizationId, session.userId, {
    ...parsed.data,
    advisorUserId,
  });
  return Response.json({ ok: true, id }, { status: 201 });
});

import { z } from "zod";
import { apiError, intParam, parseBody, withPermission } from "@/lib/api";
import { normalizarRol, puede } from "@/server/permisos/policy";
import {
  createProperty,
  listProperties,
  type PropertyFilters,
} from "@/server/propiedades/service";
import { createPropertySchema, PROPERTY_TYPES } from "@/server/propiedades/schema";

export const dynamic = "force-dynamic";

const statuses = ["borrador", "activa", "apartada", "vendida", "rentada", "retirada"] as const;
const operations = ["venta", "renta"] as const;

/** GET — listado del inventario, siempre limitado a la organización activa. */
export const GET = withPermission("propiedades", "view", async (session, req: Request) => {
  if (!normalizarRol(session.role)) {
    return apiError(403, "forbidden", "Rol sin permisos para el inventario");
  }
  const url = new URL(req.url);
  const rawOperation = url.searchParams.get("operacion");
  const rawStatus = url.searchParams.get("estado");
  const rawType = url.searchParams.get("tipo");
  const parsed = z
    .object({
      operation: z.enum(operations).optional(),
      status: z.enum(statuses).optional(),
      type: z.enum(PROPERTY_TYPES).optional(),
    })
    .safeParse({
      operation: rawOperation || undefined,
      status: rawStatus || undefined,
      type: rawType || undefined,
    });
  if (!parsed.success) {
    return apiError(422, "invalid_filter", "Algún filtro de inventario no es válido");
  }
  const filters: PropertyFilters = {
    limit: intParam(url, "limit", { fallback: 50, min: 1, max: 200 }),
    offset: intParam(url, "offset", { fallback: 0, min: 0, max: 100_000 }),
    operation: parsed.data.operation,
    status: parsed.data.status,
    type: parsed.data.type,
    city: url.searchParams.get("ciudad")?.trim() || undefined,
  };
  if (filters.city && filters.city.length > 120) {
    return apiError(422, "invalid_filter", "La ciudad no puede exceder 120 caracteres");
  }
  const properties = await listProperties(session.organizationId, session, filters);
  return Response.json({ properties });
});

/** POST — crear inmueble físico y su primera publicación en una transacción. */
export const POST = withPermission("propiedades", "create", async (session, req: Request) => {
  if (!puede(session, "crear", "propiedad")) {
    return apiError(403, "forbidden", "Solo un administrador puede crear propiedades");
  }
  const body = await parseBody(req, createPropertySchema);
  if (!body.ok) return body.response;
  try {
    const id = await createProperty(session.organizationId, session.userId, body.data);
    return Response.json({ ok: true, id }, { status: 201 });
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "";
    if (code === "23505") {
      return apiError(409, "property_code_conflict", "Ya existe una propiedad con esa clave");
    }
    throw error;
  }
});

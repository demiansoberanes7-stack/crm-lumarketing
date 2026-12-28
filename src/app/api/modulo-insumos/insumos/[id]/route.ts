import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { deleteModuloInsumo, updateModuloInsumo } from "@/server/modulo-insumos/service";
import { moduloInsumosErrorResponse } from "@/server/modulo-insumos/http";
import { notifySoon } from "@/server/notifications/events";
import { ensureModuloInsumosSchema } from "@/server/modulo-insumos/schema";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  unitPriceCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  minimumQuantity: z.number().finite().min(0).max(1_000_000).nullable().optional(),
  targetQuantity: z.number().finite().min(0).max(1_000_000).optional(),
  active: z.boolean().optional(),
});

export const PATCH = withAuth(async (session, request: Request, { params }: Params) => {
  await ensureModuloInsumosSchema();
  const { id } = await params;
  const body = await parseBody(request, patchSchema);
  if (!body.ok) return body.response;
  try {
    const insumo = await updateModuloInsumo({
      organizationId: session.organizationId, materialId: id, userId: session.userId, ...body.data,
    });
    notifySoon(session.organizationId, "supply.low");
    notifySoon(session.organizationId, "supply.out");
    return Response.json({ ok: true, insumo });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});

export const DELETE = withAuth(async (session, _request: Request, { params }: Params) => {
  await ensureModuloInsumosSchema();
  const { id } = await params;
  try {
    const result = await deleteModuloInsumo(session.organizationId, id);
    return Response.json({ ok: true, ...result });
  } catch (error) {
    return moduloInsumosErrorResponse(error);
  }
});

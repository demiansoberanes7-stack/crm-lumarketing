import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { SUPPLY_MAX_CENTS } from "@/lib/supplier-offer";
import { followSupplyCost, serializeSupplierService } from "@/server/supplier-services";
import { getSupplierById } from "@/server/suppliers";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string; serviceId: string }> };

function isAdministrator(role: string): boolean {
  return role === "owner" || role === "admin";
}

const patchSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  costCents: z.number().int().min(0).max(100_000_000_000).optional(),
  profitPercentBps: z.number().int().min(0).max(100_000).optional(),
  currency: z.string().trim().min(3).max(10).optional(),
  active: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, "Indica qué campo actualizar");

export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (!isAdministrator(session.role)) return apiError(403, "forbidden", "Solo administración puede configurar servicios y márgenes.");
  const { id: supplierId, serviceId } = await ctx.params;
  if (!await getSupplierById(session.organizationId, supplierId)) {
    return apiError(404, "supplier_not_found", "Proveedor no encontrado");
  }
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const db = getDb();
  const [existing] = await db.select().from(schema.supplierService).where(scoped(
    schema.supplierService.organizationId,
    session.organizationId,
    and(eq(schema.supplierService.id, serviceId), eq(schema.supplierService.supplierId, supplierId))
  )).limit(1);
  if (!existing) return apiError(404, "service_not_found", "Servicio no encontrado");

  const supply = existing.kind === "insumo";
  const cost = body.data.costCents;
  if (supply && body.data.profitPercentBps) return apiError(422, "supply_without_profit", "Un insumo no lleva ganancia: se consume, no se revende.");
  if (supply && cost !== undefined && cost > SUPPLY_MAX_CENTS) return apiError(422, "cost_too_high", "El costo por unidad es demasiado alto.");
  await db.transaction(async (tx) => {
    if (supply && existing.materialId && cost !== undefined) await followSupplyCost(tx, session.organizationId, existing.materialId, existing.costCents, cost);
    await tx.update(schema.supplierService)
      .set({ ...body.data, updatedAt: new Date() })
      .where(scoped(
        schema.supplierService.organizationId,
        session.organizationId,
        and(eq(schema.supplierService.id, serviceId), eq(schema.supplierService.supplierId, supplierId))
      ));
  });
  const [updated] = await db.select().from(schema.supplierService).where(scoped(
    schema.supplierService.organizationId,
    session.organizationId,
    and(eq(schema.supplierService.id, serviceId), eq(schema.supplierService.supplierId, supplierId))
  )).limit(1);
  if (!updated) return apiError(404, "service_not_found", "Servicio no encontrado");
  return Response.json({ service: serializeSupplierService(updated, true) });
});

export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  if (!isAdministrator(session.role)) return apiError(403, "forbidden", "Solo administración puede eliminar servicios.");
  const { id: supplierId, serviceId } = await ctx.params;
  const db = getDb();
  const [deleted] = await db.delete(schema.supplierService).where(scoped(
    schema.supplierService.organizationId,
    session.organizationId,
    and(eq(schema.supplierService.id, serviceId), eq(schema.supplierService.supplierId, supplierId))
  )).returning({ id: schema.supplierService.id });
  if (!deleted) return apiError(404, "service_not_found", "Servicio no encontrado");
  return Response.json({ deleted: true });
});

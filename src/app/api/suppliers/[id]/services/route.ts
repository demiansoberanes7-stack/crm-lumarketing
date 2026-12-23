import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { getSupplierById } from "@/server/suppliers";
import { serializeSupplierService } from "@/server/supplier-services";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

function isAdministrator(role: string): boolean {
  return role === "owner" || role === "admin";
}

export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id: supplierId } = await ctx.params;
  const supplier = await getSupplierById(session.organizationId, supplierId);
  if (!supplier || (!isAdministrator(session.role) && supplier.archivedAt)) {
    return apiError(404, "supplier_not_found", "Proveedor no encontrado");
  }
  const rows = await getDb()
    .select()
    .from(schema.supplierService)
    .where(and(
      scoped(schema.supplierService.organizationId, session.organizationId),
      eq(schema.supplierService.supplierId, supplierId),
      isAdministrator(session.role) ? undefined : eq(schema.supplierService.active, true)
    ))
    .orderBy(desc(schema.supplierService.updatedAt))
    .limit(200);
  return Response.json({
    services: rows.map((row) => serializeSupplierService(row, isAdministrator(session.role))),
  });
});

const createSchema = z.object({
  title: z.string().trim().min(1, "Título requerido").max(255),
  description: z.string().trim().max(4000).nullable().optional(),
  costCents: z.number().int().min(0).max(100_000_000_000),
  profitPercentBps: z.number().int().min(0).max(100_000),
  currency: z.string().trim().min(3).max(10).default("MXN"),
});

export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  if (!isAdministrator(session.role)) return apiError(403, "forbidden", "Solo administración puede configurar servicios y márgenes.");
  const { id: supplierId } = await ctx.params;
  if (!await getSupplierById(session.organizationId, supplierId)) {
    return apiError(404, "supplier_not_found", "Proveedor no encontrado");
  }
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const id = newId("supplierService");
  const db = getDb();
  await db.insert(schema.supplierService).values({
    id,
    organizationId: session.organizationId,
    supplierId,
    title: body.data.title,
    description: body.data.description ?? null,
    costCents: body.data.costCents,
    profitPercentBps: body.data.profitPercentBps,
    currency: body.data.currency,
  });
  const [created] = await db.select().from(schema.supplierService).where(scoped(
    schema.supplierService.organizationId,
    session.organizationId,
    eq(schema.supplierService.id, id)
  )).limit(1);
  if (!created) return apiError(500, "create_failed", "No se pudo guardar el servicio");
  return Response.json({ service: serializeSupplierService(created, true) }, { status: 201 });
});

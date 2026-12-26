import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { getSupplierById } from "@/server/suppliers";
import { SUPPLY_MAX_CENTS, SUPPLY_UNIT_VALUES } from "@/lib/supplier-offer";
import { ensureModuloInsumosSchema } from "@/server/modulo-insumos/schema";
import { linkSupply, serializeSupplierService } from "@/server/supplier-services";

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
      // Un asesor no ve insumos: su precio es nuestro costo.
      isAdministrator(session.role) ? undefined : and(eq(schema.supplierService.active, true), eq(schema.supplierService.kind, "servicio"))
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
  profitPercentBps: z.number().int().min(0).max(100_000).default(0),
  currency: z.string().trim().min(3).max(10).default("MXN"),
  kind: z.enum(["servicio", "insumo"]).default("servicio"),
  unit: z.enum(SUPPLY_UNIT_VALUES).nullable().optional(),
}).superRefine((value, context) => {
  if (value.kind !== "insumo") return;
  if (!value.unit) context.addIssue({ code: "custom", path: ["unit"], message: "Elige la unidad: kilo, pieza, litro…" });
  if (value.costCents > SUPPLY_MAX_CENTS) context.addIssue({ code: "custom", path: ["costCents"], message: "El costo por unidad es demasiado alto." });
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
  const supply = body.data.kind === "insumo";
  if (supply) await ensureModuloInsumosSchema();
  await db.transaction(async (tx) => tx.insert(schema.supplierService).values({
    kind: body.data.kind,
    unit: supply ? body.data.unit! : null,
    materialId: supply ? await linkSupply(tx, session.organizationId, { name: body.data.title, unit: body.data.unit!, costCents: body.data.costCents }) : null,
    id,
    organizationId: session.organizationId,
    supplierId,
    title: body.data.title,
    description: body.data.description ?? null,
    costCents: body.data.costCents,
    // Un insumo se consume, no se revende: no lleva ganancia.
    profitPercentBps: supply ? 0 : body.data.profitPercentBps,
    currency: body.data.currency,
  }));
  const [created] = await db.select().from(schema.supplierService).where(scoped(
    schema.supplierService.organizationId,
    session.organizationId,
    eq(schema.supplierService.id, id)
  )).limit(1);
  if (!created) return apiError(500, "create_failed", "No se pudo guardar el servicio");
  return Response.json({ service: serializeSupplierService(created, true) }, { status: 201 });
});

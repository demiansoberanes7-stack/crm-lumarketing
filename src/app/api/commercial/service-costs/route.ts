import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { serializeServiceCost } from "@/server/commercial/serialize";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.serviceCost)
    .where(scoped(schema.serviceCost.organizationId, session.organizationId))
    .orderBy(desc(schema.serviceCost.createdAt))
    .limit(200);
  return Response.json({ serviceCosts: rows.map((row) => serializeServiceCost(row, { includeSensitive: session.role === "owner" || session.role === "admin" })) });
});

const createSchema = z.object({
  supplierId: z.string().max(255).nullable().optional(),
  service: z.string().max(100).nullable().optional(),
  name: z.string().trim().min(1, "Nombre requerido").max(255),
  description: z.string().max(4000).nullable().optional(),
  costCents: z.number().int().min(0).max(2147483647),
  profitPercentBps: z.number().int().min(0).max(100000),
  // Vínculo con el catálogo: permite cruzar el costo de prestación con el
  // producto que se vende (serialize lo expone al panel Comercial).
  catalogProductId: z.string().max(255).nullable().optional(),
  effectiveFrom: z.coerce.date().nullable().optional(),
  effectiveTo: z.coerce.date().nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  if (session.role !== "owner" && session.role !== "admin") return apiError(403, "forbidden", "Sólo administración puede configurar servicios");
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  if (body.data.supplierId) {
    const [supplier] = await db
      .select({ id: schema.supplier.id })
      .from(schema.supplier)
      .where(scoped(schema.supplier.organizationId, session.organizationId, eq(schema.supplier.id, body.data.supplierId)))
      .limit(1);
    if (!supplier) return apiError(422, "invalid_supplier", "El proveedor no pertenece a esta organización");
  }
  const id = newId("serviceCost");
  await db.insert(schema.serviceCost).values({
    id,
    organizationId: session.organizationId,
    supplierId: body.data.supplierId ?? null,
    service: body.data.service ?? null,
    name: body.data.name,
    description: body.data.description ?? null,
    costCents: body.data.costCents,
    profitPercentBps: body.data.profitPercentBps,
    catalogProductId: body.data.catalogProductId ?? null,
    effectiveFrom: body.data.effectiveFrom ?? null,
    effectiveTo: body.data.effectiveTo ?? null,
    notes: body.data.notes ?? null,
  });

  const row = await db
    .select()
    .from(schema.serviceCost)
    .where(scoped(schema.serviceCost.organizationId, session.organizationId, eq(schema.serviceCost.id, id)));
  const created = row[0];
  if (!created) {
    return Response.json({ error: { code: "create_failed" } }, { status: 500 });
  }
  return Response.json({ serviceCost: serializeServiceCost(created) }, { status: 201 });
});

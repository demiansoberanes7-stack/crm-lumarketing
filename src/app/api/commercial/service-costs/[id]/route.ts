import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { serializeServiceCost } from "@/server/commercial/serialize";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

async function getCost(orgId: string, id: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.serviceCost)
    .where(
      scoped(schema.serviceCost.organizationId, orgId, eq(schema.serviceCost.id, id))
    );
  return rows[0] ?? null;
}

const patchSchema = z.object({
  supplierId: z.string().max(255).nullable().optional(),
  service: z.string().max(100).nullable().optional(),
  name: z.string().trim().min(1).max(255).optional(),
  description: z.string().max(4000).nullable().optional(),
  costCents: z.number().int().min(0).max(2147483647).optional(),
  profitPercentBps: z.number().int().min(0).max(100000).optional(),
  catalogProductId: z.string().max(255).nullable().optional(),
  effectiveFrom: z.coerce.date().nullable().optional(),
  effectiveTo: z.coerce.date().nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
});

export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  if (session.role !== "owner" && session.role !== "admin") return apiError(403, "forbidden", "Sólo administración puede configurar servicios");
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const cost = await getCost(session.organizationId, id);
  if (!cost) return apiError(404, "not_found", "Costo no encontrado");

  if (body.data.supplierId) {
    const [supplier] = await getDb()
      .select({ id: schema.supplier.id })
      .from(schema.supplier)
      .where(scoped(schema.supplier.organizationId, session.organizationId, eq(schema.supplier.id, body.data.supplierId)))
      .limit(1);
    if (!supplier) return apiError(422, "invalid_supplier", "El proveedor no pertenece a esta organización");
  }

  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (body.data.supplierId !== undefined) set.supplierId = body.data.supplierId;
  if (body.data.service !== undefined) set.service = body.data.service;
  if (body.data.name !== undefined) set.name = body.data.name;
  if (body.data.description !== undefined) set.description = body.data.description;
  if (body.data.costCents !== undefined) set.costCents = body.data.costCents;
  if (body.data.profitPercentBps !== undefined) set.profitPercentBps = body.data.profitPercentBps;
  if (body.data.catalogProductId !== undefined) set.catalogProductId = body.data.catalogProductId;
  if (body.data.effectiveFrom !== undefined) set.effectiveFrom = body.data.effectiveFrom;
  if (body.data.effectiveTo !== undefined) set.effectiveTo = body.data.effectiveTo;
  if (body.data.notes !== undefined) set.notes = body.data.notes;

  const db = getDb();
  await db
    .update(schema.serviceCost)
    .set(set)
    .where(
      scoped(schema.serviceCost.organizationId, session.organizationId, eq(schema.serviceCost.id, id))
    );

  const updated = await getCost(session.organizationId, id);
  if (!updated) return apiError(404, "not_found", "Costo no encontrado");
  return Response.json({ serviceCost: serializeServiceCost(updated, { includeSensitive: true }) });
});

export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  if (session.role !== "owner" && session.role !== "admin") return apiError(403, "forbidden", "Sólo administración puede eliminar servicios");
  const { id } = await ctx.params;
  const cost = await getCost(session.organizationId, id);
  if (!cost) return apiError(404, "not_found", "Costo no encontrado");

  const db = getDb();
  await db
    .delete(schema.serviceCost)
    .where(
      scoped(schema.serviceCost.organizationId, session.organizationId, eq(schema.serviceCost.id, id))
    );
  return Response.json({ ok: true });
});

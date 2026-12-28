import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { serializeServiceCost } from "@/server/commercial/serialize";
import { productError } from "@/server/party";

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
  service: z.string().max(100).nullable().optional(),
  name: z.string().trim().min(1, "Nombre requerido").max(255),
  costCents: z.number().int().min(0).max(100_000_000_000),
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
  const invalid = await productError(session, body.data.catalogProductId);
  if (invalid) return invalid;

  const db = getDb();
  const id = newId("serviceCost");
  await db.insert(schema.serviceCost).values({
    id,
    organizationId: session.organizationId,
    service: body.data.service ?? null,
    name: body.data.name,
    costCents: body.data.costCents,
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

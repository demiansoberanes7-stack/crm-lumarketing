import { sql } from "drizzle-orm";
import { apiError, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { normalizarRol } from "@/server/permisos/policy";

export const dynamic = "force-dynamic";

export const GET = withPermission("reportes", "view",async (session) => {
  const rol = normalizarRol(session.role);
  if (!rol) return apiError(403, "forbidden", "Sin permiso");
  const orgId = session.organizationId;
  const db = getDb();

  const [listings, charges, fichas] = await Promise.all([
    db
      .select({
        operation: schema.propertyListing.operation,
        status: schema.propertyListing.status,
        count: sql<number>`count(*)::int`,
        totalCents: sql<number>`coalesce(sum(${schema.propertyListing.priceCents}), 0)::bigint`,
      })
      .from(schema.propertyListing)
      .where(scoped(schema.propertyListing.organizationId, orgId))
      .groupBy(schema.propertyListing.operation, schema.propertyListing.status),
    db
      .select({
        status: schema.rentalCharge.status,
        count: sql<number>`count(*)::int`,
        totalCents: sql<number>`coalesce(sum(${schema.rentalCharge.amountCents}), 0)::bigint`,
      })
      .from(schema.rentalCharge)
      .where(scoped(schema.rentalCharge.organizationId, orgId))
      .groupBy(schema.rentalCharge.status),
    db
      .select({
        action: schema.fichaPdfEvento.action,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.fichaPdfEvento)
      .where(scoped(schema.fichaPdfEvento.organizationId, orgId))
      .groupBy(schema.fichaPdfEvento.action),
  ]);

  const fichasDescargadas = fichas.find((f) => f.action === "descargada")?.count ?? 0;
  const fichasEnviadas = fichas.find((f) => f.action === "enviada")?.count ?? 0;

  return Response.json({
    inventario: listings.map((l) => ({
      operation: l.operation,
      status: l.status,
      count: Number(l.count),
      totalCents: Number(l.totalCents),
    })),
    cobranza: charges.map((c) => ({
      status: c.status,
      count: Number(c.count),
      totalCents: Number(c.totalCents),
    })),
    fichasPdf: {
      descargadas: Number(fichasDescargadas),
      enviadas: Number(fichasEnviadas),
    },
  });
});

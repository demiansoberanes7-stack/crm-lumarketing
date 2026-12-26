import { and, eq, sql } from "drizzle-orm";
import type { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { moduloInsumosMaterial } from "@/lib/modulo-insumos/schema";
import { newMaterialId } from "@/server/modulo-insumos/service";

type SupplierService = typeof schema.supplierService.$inferSelect;

export function serializeSupplierService(row: SupplierService, canViewCost: boolean) {
  const profitCents = Math.round(row.costCents * row.profitPercentBps / 10_000);
  return {
    id: row.id,
    supplierId: row.supplierId,
    kind: row.kind,
    unit: row.unit,
    title: row.title,
    description: row.description,
    costCents: canViewCost ? row.costCents : null,
    profitPercentBps: canViewCost ? row.profitPercentBps : null,
    profitCents: canViewCost ? profitCents : null,
    suggestedPriceCents: row.costCents + profitCents,
    currency: row.currency,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * El insumo que surte el proveedor: el que ya existe con ese nombre y unidad, o
 * uno nuevo. A uno existente no se le cambia el precio que ya tenía.
 */
export async function linkSupply(tx: Tx, organizationId: string, input: { name: string; unit: string; costCents: number }): Promise<string> {
  const material = moduloInsumosMaterial;
  const [found] = await tx.select({ id: material.id, price: material.unitPriceCents }).from(material)
    .where(scoped(material.organizationId, organizationId, and(
      sql`lower(${material.name}) = lower(${input.name})`,
      sql`lower(${material.unit}) = lower(${input.unit})`
    ))).limit(1);
  if (!found) {
    const id = newMaterialId();
    await tx.insert(material).values({ id, organizationId, name: input.name, unit: input.unit, unitPriceCents: input.costCents, active: true });
    return id;
  }
  await tx.update(material).set({ active: true, unitPriceCents: found.price ?? input.costCents, updatedAt: new Date() })
    .where(scoped(material.organizationId, organizationId, eq(material.id, found.id)));
  return found.id;
}

/** Si el precio del insumo venía de este proveedor, sigue su nuevo costo; si se puso a mano, se respeta. */
export async function followSupplyCost(tx: Tx, organizationId: string, materialId: string, before: number, after: number): Promise<void> {
  const material = moduloInsumosMaterial;
  await tx.update(material).set({ unitPriceCents: after, updatedAt: new Date() })
    .where(scoped(material.organizationId, organizationId, and(eq(material.id, materialId), eq(material.unitPriceCents, before))));
}

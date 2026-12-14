import type { schema } from "@/lib/db";

type SupplierService = typeof schema.supplierService.$inferSelect;

export function serializeSupplierService(row: SupplierService, canViewCost: boolean) {
  const profitCents = Math.round(row.costCents * row.profitPercentBps / 10_000);
  return {
    id: row.id,
    supplierId: row.supplierId,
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

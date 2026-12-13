import type {
  campaign,
  serviceCost,
  marketplaceOrder,
} from "@/lib/db/schema";

type Campaign = typeof campaign.$inferSelect;
type ServiceCost = typeof serviceCost.$inferSelect;
type MarketplaceOrder = typeof marketplaceOrder.$inferSelect;

export function serializeCampaign(row: Campaign) {
  return {
    id: row.id,
    platform: row.platform,
    name: row.name,
    externalId: row.externalId,
    objective: row.objective,
    status: row.status,
    currency: row.currency,
    budgetPlannedCents: row.budgetPlannedCents,
    startDate: row.startDate?.toISOString() ?? null,
    endDate: row.endDate?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeServiceCost(row: ServiceCost, options: { includeSensitive?: boolean } = {}) {
  const includeSensitive = options.includeSensitive ?? true;
  const profitCents = Math.round(row.costCents * row.profitPercentBps / 10000);
  return {
    id: row.id,
    supplierId: row.supplierId,
    catalogProductId: row.catalogProductId,
    service: row.service,
    name: row.name,
    description: row.description,
    costCents: includeSensitive ? row.costCents : null,
    profitPercentBps: includeSensitive ? row.profitPercentBps : null,
    profitCents: includeSensitive ? profitCents : null,
    suggestedPriceCents: row.costCents + profitCents,
    currency: row.currency,
    effectiveFrom: row.effectiveFrom?.toISOString() ?? null,
    effectiveTo: row.effectiveTo?.toISOString() ?? null,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeMarketplaceOrder(row: MarketplaceOrder) {
  return {
    id: row.id,
    platform: row.platform,
    externalId: row.externalId,
    orderNumber: row.orderNumber,
    contactId: row.contactId,
    itemName: row.itemName,
    quantity: row.quantity,
    amountCents: row.amountCents,
    commissionCents: row.commissionCents,
    currency: row.currency,
    status: row.status,
    orderedAt: row.orderedAt.toISOString(),
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

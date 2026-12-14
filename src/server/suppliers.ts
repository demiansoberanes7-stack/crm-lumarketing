import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { SupplierDto } from "@/lib/types";

export function serializeSupplier(s: typeof schema.supplier.$inferSelect, includeSensitive = true): SupplierDto {
  return {
    id: s.id,
    name: s.name,
    tradeName: includeSensitive ? s.tradeName : null,
    contactName: includeSensitive ? s.contactName : null,
    phone: includeSensitive ? s.phone : null,
    email: includeSensitive ? s.email : null,
    rfc: includeSensitive ? s.rfc : null,
    address: includeSensitive ? s.address : null,
    website: s.website,
    category: s.category,
    paymentTerms: includeSensitive ? s.paymentTerms : null,
    rating: s.rating,
    notes: includeSensitive ? s.notes : null,
    archivedAt: includeSensitive ? s.archivedAt?.toISOString() ?? null : null,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

export async function getSupplierById(organizationId: string, id: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.supplier)
    .where(
      scoped(
        schema.supplier.organizationId,
        organizationId,
        eq(schema.supplier.id, id)
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

import { DEFAULT_SUPPLIER_CATEGORIES, supplierCategoriesSchema, type SupplierCategory } from "@/lib/supplier-categories";
import { readOrganizationMetadata, updateOrganizationMetadata } from "@/server/organization-metadata";

const KEY = "supplierCategories";

export async function getSupplierCategories(organizationId: string): Promise<SupplierCategory[]> {
  const parsed = supplierCategoriesSchema.safeParse((await readOrganizationMetadata(organizationId))?.[KEY]);
  return parsed.success ? parsed.data : DEFAULT_SUPPLIER_CATEGORIES;
}

export async function saveSupplierCategories(organizationId: string, categories: SupplierCategory[]): Promise<void> {
  await updateOrganizationMetadata(organizationId, (metadata) => { metadata[KEY] = categories; });
}

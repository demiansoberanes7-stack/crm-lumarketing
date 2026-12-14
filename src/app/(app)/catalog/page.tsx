import { CatalogClient } from "@/components/catalog/catalog-client";
import { requireSession } from "@/lib/auth/session";
import { getInventoryMode } from "@/server/catalog/inventory-settings";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  const session = await requireSession();
  const mode = await getInventoryMode(session.organizationId);
  return <CatalogClient inventoryMode={mode} role={session.role} />;
}

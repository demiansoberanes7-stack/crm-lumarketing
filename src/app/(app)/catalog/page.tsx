import { CatalogClient } from "@/components/catalog/catalog-client";
import { requireSession } from "@/lib/auth/session";
import { getInventoryLanding } from "@/server/catalog/inventory-landing";
import { featureOn } from "@/server/features";
import { getInventoryMode } from "@/server/catalog/inventory-settings";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  const session = await requireSession();
  const [mode, landing] = await Promise.all([
    getInventoryMode(session.organizationId),
    getInventoryLanding(session.organizationId),
  ]);
  return <CatalogClient inventoryMode={mode} role={session.role} landing={landing} photos={featureOn("fotos")} />;
}

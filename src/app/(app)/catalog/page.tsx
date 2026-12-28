import { CatalogClient } from "@/components/catalog/catalog-client";
import { requireSession } from "@/lib/auth/session";
import { getInventoryLanding } from "@/server/catalog/inventory-landing";
import { myLandingLink } from "@/server/catalog/landing-metrics";
import { featureOn } from "@/server/features";
import { maxImagesPerProduct } from "@/lib/product-images";
import { getInventoryMode } from "@/server/catalog/inventory-settings";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  const session = await requireSession();
  const [mode, landing] = await Promise.all([
    getInventoryMode(session.organizationId),
    getInventoryLanding(session.organizationId),
  ]);
  // Quien opera la instancia y está de visita comparte el enlace general, no uno suyo.
  const mine = landing.enabled && !session.visiting ? await myLandingLink(session.organizationId, session.userId) : null;
  return <CatalogClient maxPhotos={maxImagesPerProduct()} mine={mine} inventoryMode={mode} role={session.role} landing={landing} photos={featureOn("fotos")} />;
}

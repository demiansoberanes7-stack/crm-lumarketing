import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { decryptSecret } from "@/lib/crypto";
import type { ConnectEvent } from "@/lib/connect/contract";
import { deliverConnectEvent } from "./webhooks";

/** Invalida caches de los sitios autorizados sin exponer datos del inmueble. */
export async function notifyConnectCatalogChange(
  organizationId: string,
  productId: string,
  event: Extract<ConnectEvent, "propiedad.creada" | "propiedad.actualizada" | "propiedad.eliminada" | "fotos.cambiadas">
): Promise<void> {
  try {
    const integrations = await getDb().select().from(schema.connectIntegration).where(
      scoped(schema.connectIntegration.organizationId, organizationId, eq(schema.connectIntegration.status, "activa"))
    );
    for (const integration of integrations) {
      if (!integration.webhookUrl || !(integration.webhookEvents ?? []).includes(event)) continue;
      const secret = integration.webhookSecretCipher && integration.webhookSecretIv && integration.webhookSecretTag
        ? decryptSecret({ cipher: integration.webhookSecretCipher, iv: integration.webhookSecretIv, tag: integration.webhookSecretTag })
        : null;
      if (!secret) continue;
      // WP receives only an opaque identifier and then reconciles the complete,
      // currently authorized snapshot. No private product fields leave CRM.
      try {
        await deliverConnectEvent(integration, event, { propertyId: productId }, { maxRetries: 0, secret });
      } catch (error) {
        console.error("[lumark-connect] No se pudo invalidar la caché de WordPress:", error instanceof Error ? error.message : "error");
      }
    }
  } catch (error) {
    console.error("[lumark-connect] No se pudo localizar el webhook de WordPress:", error instanceof Error ? error.message : "error");
  }
}

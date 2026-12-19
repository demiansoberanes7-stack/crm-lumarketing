import { publish } from "@/server/events/bus";
import { publishWebhook } from "@/server/webhooks/dispatcher";

/**
 * Se llama SIEMPRE después del commit de BD. SSE refetch inmediato y webhook
 * para consumidores externos; nunca se publica antes de confirmar la escritura.
 */
export function notifyCatalogPublished(
  organizationId: string,
  data: { configId: string; userId: string; slug: string; action: string }
): void {
  publish(organizationId, { type: "catalog.published", data });
  publishWebhook(organizationId, "catalog.published", data);
}

import { MetaApiError } from "@/lib/meta/client";

/**
 * Un rechazo de este evento en particular; lo demás (caída, permisos, límite) se
 * reintenta. El subcódigo 33 es «no veo ese conjunto de datos»: falla la conexión,
 * no el evento, y darlos por perdidos vaciaría la cola.
 */
export function isPermanent(error: unknown): boolean {
  if (!(error instanceof MetaApiError) || error.status !== 400 || error.code !== 100) return false;
  const details = error.details as { error?: { error_subcode?: number } } | null;
  return details?.error?.error_subcode !== 33;
}

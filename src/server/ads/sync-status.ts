import { graphHint } from "@/server/integrations/test-connection";

/**
 * Último desenlace de la lectura de Meta Ads por negocio, para que una falla
 * no se vea igual que una cuenta sin campañas.
 *
 * Vive en memoria a propósito (una instancia = un proceso): el barrido lo
 * vuelve a llenar minutos después de arrancar y no hace falta otra tabla.
 */
const state = globalThis as typeof globalThis & { __metaAdsErrors?: Map<string, string> };
const errors = (state.__metaAdsErrors ??= new Map<string, string>());

export function setSyncError(organizationId: string, message: string | null): void {
  if (message) errors.set(organizationId, message);
  else errors.delete(organizationId);
}

export function getSyncError(organizationId: string): string | null {
  return errors.get(organizationId) ?? null;
}

/** Error de Graph en palabras del negocio; jamás incluye el token. */
export function describeSyncError(detail: string, accessToken: string): string {
  let message = "";
  let code: number | undefined;
  try {
    const error = (JSON.parse(detail) as { error?: { message?: string; code?: number } }).error;
    message = error?.message ?? "";
    code = error?.code;
  } catch {
    message = detail;
  }
  // El 100 aquí no es la cuenta (la prueba de conexión ya la validó), sino la
  // consulta: el texto de Meta dice más que nuestra pista.
  const hint = code === 100 ? null : graphHint(code);
  if (hint) return hint;
  const clean = message.split(accessToken).join("····").slice(0, 200).trim();
  return clean ? `Meta rechazó la lectura: ${clean}` : "Meta no respondió a la lectura de campañas.";
}

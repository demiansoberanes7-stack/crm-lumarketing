import { authenticateApiKey } from "@/server/connect/auth";
import type { ConnectAuth } from "@/server/connect/auth";

/**
 * Extrae la API Key de una petición: `Authorization: Bearer <key>` o `x-api-key`.
 * El proxy de la landing envía ambos con la misma clave.
 */
export function extractApiKey(req: Request): string | null {
  const authorization = req.headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) {
    const token = authorization.slice("Bearer ".length).trim();
    if (token) return token;
  }
  return req.headers.get("x-api-key");
}

/** Autentica la API Key contra las claves de integración del CRM. */
export async function authenticateLumarkConnect(
  req: Request
): Promise<ConnectAuth | null> {
  const apiKey = extractApiKey(req);
  if (!apiKey) return null;
  return authenticateApiKey(apiKey, null);
}

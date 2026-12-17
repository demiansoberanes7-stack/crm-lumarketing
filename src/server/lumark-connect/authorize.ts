import { apiError } from "@/lib/api";
import {
  checkConnectRateLimit,
  type ConnectAuth,
} from "@/server/connect/auth";
import type { ConnectPermission } from "@/lib/connect/contract";
import { authenticateLumarkConnect } from "./auth";

/**
 * Autentica la API Key del proxy de la landing y exige un permiso de
 * integración (catálogo de permisos de Lumark Connect).
 */
export async function authorizeLumarkConnect(
  req: Request,
  permission: ConnectPermission
): Promise<ConnectAuth | Response> {
  if (!(await checkConnectRateLimit(req))) {
    return apiError(429, "rate_limited", "Demasiados intentos; inténtalo de nuevo en un minuto");
  }
  const auth = await authenticateLumarkConnect(req);
  if (!auth) {
    return apiError(401, "invalid_credentials", "API Key inválida o revocada");
  }
  if (!auth.permissions.has(permission)) {
    return apiError(403, "forbidden", `Permiso no concedido: ${permission}`);
  }
  return auth;
}

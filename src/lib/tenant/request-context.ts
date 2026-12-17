import { apiError, withPermission } from "@/lib/api";
import type { Permission } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { resolveMembership } from "@/server/auth/on-signup";
import {
  resolveBusinessContext,
  TenantContextError,
  type BusinessContext,
} from "./context";

/**
 * Resuelve el contexto de la empresa activa desde la sesión del servidor y
 * confirma la membresía en BD. No acepta el ID de empresa del frontend como
 * fuente: si llega uno distinto, lo rechaza.
 */
export async function requireBusinessContext(options?: {
  requestedOrganizationId?: string | null;
}): Promise<BusinessContext> {
  const session = await requireSession();
  const membership = await resolveMembership(session.userId, session.organizationId);
  return resolveBusinessContext({
    session,
    membership,
    requestedOrganizationId: options?.requestedOrganizationId,
  });
}

function requestIn(args: unknown[]): Request | null {
  for (const arg of args) {
    if (
      arg &&
      typeof arg === "object" &&
      typeof (arg as { url?: unknown }).url === "string" &&
      typeof (arg as { method?: unknown }).method === "string"
    ) {
      return arg as Request;
    }
  }
  return null;
}

/**
 * Equivalente a `withPermission` que entrega un contexto empresarial ya
 * verificado en vez de la sesión cruda. Es la integración controlada del
 * servicio en el módulo de contactos.
 */
export function withBusinessContext<Args extends unknown[]>(
  permission: Permission,
  handler: (ctx: BusinessContext, ...args: Args) => Promise<Response>
): (...args: Args) => Promise<Response> {
  return withPermission(permission, async (_session, ...args: Args) => {
    const req = requestIn(args);
    const requestedOrganizationId = req
      ? new URL(req.url).searchParams.get("organizationId")
      : null;
    try {
      const ctx = await requireBusinessContext({ requestedOrganizationId });
      return await handler(ctx, ...args);
    } catch (error) {
      if (error instanceof TenantContextError) {
        return apiError(error.status, error.code, error.message);
      }
      throw error;
    }
  });
}

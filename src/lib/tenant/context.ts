import { hasPermission, type Permission } from "@/lib/auth/permissions";
import type { SessionContext } from "@/lib/auth/session";

/**
 * Contexto empresarial verificado: empresa activa, usuario autenticado,
 * membresía vigente en BD y permisos derivados del rol de esa membresía.
 *
 * El `organizationId` NUNCA se toma del body/query del frontend: viene de la
 * sesión y se confirma contra la tabla `member`. Esta función es pura para
 * poder probarla sin Next.js ni base de datos.
 */
export type BusinessContext = {
  organizationId: string;
  userId: string;
  role: string;
  membership: { organizationId: string; role: string };
  can: (permission: Permission, scope?: { assigned?: boolean }) => boolean;
};

export type TenantContextErrorCode =
  | "unauthorized"
  | "cross_organization"
  | "no_membership";

export class TenantContextError extends Error {
  readonly code: TenantContextErrorCode;
  readonly status: 401 | 403;

  constructor(code: TenantContextErrorCode, message: string) {
    super(message);
    this.name = "TenantContextError";
    this.code = code;
    this.status = code === "unauthorized" ? 401 : 403;
  }
}

export function resolveBusinessContext(input: {
  session: Pick<SessionContext, "userId" | "organizationId" | "role"> | null;
  membership: { organizationId: string; role: string } | null;
  /** Valor sospechoso enviado por el cliente; solo se usa para RECHAZARLO. */
  requestedOrganizationId?: string | null;
}): BusinessContext {
  const { session, membership, requestedOrganizationId } = input;

  if (!session?.userId || !session.organizationId) {
    throw new TenantContextError("unauthorized", "No autenticado");
  }

  if (requestedOrganizationId && requestedOrganizationId !== session.organizationId) {
    throw new TenantContextError(
      "cross_organization",
      "La empresa solicitada no coincide con la empresa activa de la sesión"
    );
  }

  // La pertenencia se confirma en la BD para la MISMA empresa de la sesión:
  // una sesión antigua o manipulada no basta para obtener el contexto.
  if (!membership || membership.organizationId !== session.organizationId) {
    throw new TenantContextError(
      "no_membership",
      "El usuario no pertenece a la empresa activa"
    );
  }

  // El rol de la membresía en BD manda sobre el claim de la sesión.
  const role = membership.role;
  return {
    organizationId: session.organizationId,
    userId: session.userId,
    role,
    membership,
    can: (permission, scope) => hasPermission(role, permission, scope),
  };
}

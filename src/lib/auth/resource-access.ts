import { canAccessAssignedRecord, canManageTeam } from "@/lib/auth/team-roles";
import type { Permission } from "@/lib/auth/permissions";
import type { BusinessContext } from "@/lib/tenant/context";

/**
 * Validación reutilizable de acciones sobre un recurso concreto.
 *
 * No define roles nuevos ni cambia la matriz: combina el permiso del rol con
 * el alcance «asignado» y con la empresa activa ya verificada del contexto.
 */
export type ResourceRef = {
  organizationId: string;
  assignedUserId?: string | null;
  createdBy?: string | null;
};

export type AuthorizationRequest = {
  permission: Permission;
  resource?: ResourceRef;
  /** Operaciones reservadas a owner/admin (regla vigente, no un permiso nuevo). */
  managersOnly?: boolean;
  /** Mensaje propio del dominio para el rechazo por permiso/alcance. */
  deniedMessage?: string;
};

export type AuthorizationDenial =
  | "cross_organization"
  | "not_assigned"
  | "forbidden";

export type AuthorizationDecision =
  | { allowed: true }
  | { allowed: false; code: AuthorizationDenial; message: string };

export function authorizeResource(
  ctx: BusinessContext,
  request: AuthorizationRequest
): AuthorizationDecision {
  if (request.resource && request.resource.organizationId !== ctx.organizationId) {
    return {
      allowed: false,
      code: "cross_organization",
      message: "El recurso pertenece a otra empresa",
    };
  }

  if (request.managersOnly && !canManageTeam(ctx.role)) {
    return {
      allowed: false,
      code: "forbidden",
      message: request.deniedMessage ?? "Solo administración puede realizar esta operación",
    };
  }

  const assigned = request.resource
    ? canAccessAssignedRecord(
        ctx.role,
        ctx.userId,
        request.resource.assignedUserId,
        request.resource.createdBy
      )
    : false;

  if (!ctx.can(request.permission, { assigned })) {
    return {
      allowed: false,
      code: assigned ? "forbidden" : "not_assigned",
      message: request.deniedMessage ?? "No tienes acceso a este recurso",
    };
  }

  return { allowed: true };
}

/** Alcance de una lista: todo, solo asignados o denegado. */
export function authorizationScope(
  ctx: BusinessContext,
  permission: Permission
): { mode: "all" | "assigned" | "denied" } {
  if (canManageTeam(ctx.role)) {
    return ctx.can(permission) ? { mode: "all" } : { mode: "denied" };
  }
  return ctx.can(permission, { assigned: true })
    ? { mode: "assigned" }
    : { mode: "denied" };
}

/** Operación reservada a owner/admin en rutas que aún reciben solo la sesión. */
export function authorizeManagerRole(
  role: string,
  deniedMessage: string
): AuthorizationDecision {
  return canManageTeam(role)
    ? { allowed: true }
    : { allowed: false, code: "forbidden", message: deniedMessage };
}

export type ContactAction = "read" | "create" | "update" | "delete";

const CONTACT_PERMISSION: Record<ContactAction, Permission> = {
  read: "contacts:read",
  create: "contacts:write",
  update: "contacts:write",
  delete: "contacts:write",
};

export function authorizeContact(
  ctx: BusinessContext,
  action: ContactAction,
  resource?: ResourceRef,
  deniedMessage?: string
): AuthorizationDecision {
  return authorizeResource(ctx, {
    permission: CONTACT_PERMISSION[action],
    resource,
    // La eliminación de contactos ya estaba reservada a owner/admin.
    managersOnly: action === "delete",
    deniedMessage,
  });
}

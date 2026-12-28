import type { SessionContext } from "@/lib/auth/session";

export type Role = "owner" | "admin" | "member";
export type Permission =
  | "expedientes:access"
  | "contratos:access"
  | "finances:access"
  | "expenses:access"
  | "charges:access"
  | "contacts:access"
  | "conversations:access"
  | "broadcasts:access"
  | "catalog:access"
  | "quotes:access"
  | "settings:access"
  | "expedientes:read"
  | "expedientes:write"
  | "contratos:read"
  | "contratos:write"
  | "finances:read"
  | "finances:write"
  | "expenses:read"
  | "expenses:write"
  | "charges:read"
  | "charges:write"
  | "contacts:read"
  | "contacts:write"
  | "conversations:read"
  | "conversations:write"
  | "broadcasts:read"
  | "broadcasts:write"
  | "catalog:read"
  | "catalog:write"
  | "quotes:read"
  | "quotes:write"
  | "settings:read"
  | "settings:write"
  | "spreadsheets:access"
  | "spreadsheets:read"
  | "spreadsheets:write";

const assignedOnly = new Set<Permission>([
  "expedientes:read",
  "expedientes:write",
  "contacts:read",
  "contacts:write",
  "conversations:read",
  "conversations:write",
]);

const allPermissions = Object.freeze(
  Object.fromEntries(
    [
      "expedientes",
      "contratos",
      "finances",
      "expenses",
      "charges",
      "contacts",
      "conversations",
      "broadcasts",
      "catalog",
      "quotes",
      "settings",
      "spreadsheets",
    ].flatMap((area) => [`${area}:access`, `${area}:read`, `${area}:write`])
      .map((permission) => [permission, true])
  ) as Record<Permission, true>
);

export const PERMISSION_MATRIX: Readonly<Record<Role, ReadonlySet<Permission>>> = {
  owner: new Set(Object.keys(allPermissions) as Permission[]),
  admin: new Set(Object.keys(allPermissions) as Permission[]),
  member: new Set([
    "expedientes:access",
    "expedientes:read",
    "expedientes:write",
    "contacts:read",
    "contacts:write",
    "contacts:access",
    "conversations:read",
    "conversations:write",
    "conversations:access",
    "catalog:access",
    "catalog:read",
    "quotes:read",
    "quotes:write",
    "quotes:access",
    "contratos:access",
    "settings:access",
    // Cuáles ve y cuáles edita lo decide `src/server/spreadsheets/service.ts`.
    "spreadsheets:access",
  ]),
};

export function hasPermission(
  role: string,
  permission: Permission,
  scope: { assigned?: boolean } = {}
): boolean {
  if (role !== "owner" && role !== "admin" && role !== "member") return false;
  if (!PERMISSION_MATRIX[role].has(permission)) return false;
  return role !== "member" || !assignedOnly.has(permission) || scope.assigned === true;
}

export function requirePermission(
  session: SessionContext,
  permission: Permission,
  scope: { assigned?: boolean } = {}
): boolean {
  return hasPermission(session.role, permission, scope);
}

export const PERMISSION_ROUTE_EXCEPTIONS = new Set<string>([
  // OAuth callbacks and provider webhooks do not expose tenant data directly.
  "settings/google/oauth/callback",
  "settings/google/personal/oauth/start",
  // Datos de la propia persona: su calendario, su avatar y sus negocios.
  "settings/google/personal",
  "settings/google/calendars",
  "settings/avatar",
  "settings/organizations",
  // El WhatsApp de su propio enlace del catálogo web.
  "catalog/landing/mio",
  // Comprueban el rol dentro del handler (`canManageTeam` o equivalente).
  "contacts/export",
  "contacts/import",
  "settings/business",
  "settings/consents",
]);

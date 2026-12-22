import type {
  ModuleId,
  ModulePermission,
  PermissionAction,
  RoleId,
  RolePermissionsMatrix,
} from "@/types/crm";

export const ROLE_IDS = ["administrador", "asesor"] as const;
export const MODULE_IDS = [
  "dashboard",
  "propiedades",
  "prospectos",
  "agenda",
  "rentas",
  "expedientes",
  "mensajeria",
  "reportes",
  "roles",
  "configuracion",
] as const;
export const PERMISSION_ACTIONS = ["view", "create", "edit", "delete", "assign"] as const;

/** Política inicial compartida por cliente y servidor. Las sobreescrituras viven en PostgreSQL. */
export const DEFAULT_ROLE_PERMISSIONS: RolePermissionsMatrix = {
  administrador: {
    dashboard: { view: true, create: true, edit: true, delete: true, assign: true },
    propiedades: { view: true, create: true, edit: true, delete: true, assign: true },
    prospectos: { view: true, create: true, edit: true, delete: true, assign: true },
    agenda: { view: true, create: true, edit: true, delete: true, assign: true },
    rentas: { view: true, create: true, edit: true, delete: true, assign: true },
    expedientes: { view: true, create: true, edit: true, delete: true, assign: true },
    mensajeria: { view: true, create: true, edit: true, delete: true, assign: true },
    reportes: { view: true, create: true, edit: true, delete: true, assign: true },
    roles: { view: true, create: true, edit: true, delete: true, assign: true },
    configuracion: { view: true, create: true, edit: true, delete: true, assign: true },
  },
  asesor: {
    dashboard: { view: true, create: false, edit: false, delete: false, assign: false },
    propiedades: { view: true, create: false, edit: true, delete: false, assign: false },
    prospectos: { view: true, create: true, edit: true, delete: false, assign: false },
    agenda: { view: true, create: true, edit: true, delete: false, assign: false },
    rentas: { view: true, create: false, edit: false, delete: false, assign: false },
    expedientes: { view: true, create: true, edit: true, delete: false, assign: false },
    mensajeria: { view: true, create: true, edit: true, delete: false, assign: false },
    reportes: { view: false, create: false, edit: false, delete: false, assign: false },
    roles: { view: false, create: false, edit: false, delete: false, assign: false },
    configuracion: { view: false, create: false, edit: false, delete: false, assign: false },
  },
};

export function isRoleId(value: unknown): value is RoleId {
  return typeof value === "string" && (ROLE_IDS as readonly string[]).includes(value);
}

export function isModuleId(value: unknown): value is ModuleId {
  return typeof value === "string" && (MODULE_IDS as readonly string[]).includes(value);
}

export function isPermissionAction(value: unknown): value is PermissionAction {
  return typeof value === "string" && (PERMISSION_ACTIONS as readonly string[]).includes(value);
}

export function cloneDefaultRolePermissions(): RolePermissionsMatrix {
  return structuredClone(DEFAULT_ROLE_PERMISSIONS);
}

/**
 * Una acción sólo tiene sentido si el módulo es visible. Si se oculta el módulo
 * se apagan todas sus acciones; si se activa una acción se enciende «Ver».
 * Evita matrices contradictorias que el usuario tendría que corregir a mano.
 */
export function normalizeRolePermissions(matrix: RolePermissionsMatrix): RolePermissionsMatrix {
  const normalized = cloneDefaultRolePermissions();
  for (const role of ROLE_IDS) {
    for (const moduleId of MODULE_IDS) {
      const source = matrix[role]?.[moduleId];
      if (!source) continue;
      const target = normalized[role][moduleId];
      const view = Boolean(source.view);
      target.view = view;
      for (const action of PERMISSION_ACTIONS) {
        if (action === "view") continue;
        target[action] = view && Boolean(source[action]);
      }
    }
  }
  return normalized;
}

export function toggleRolePermission(
  matrix: RolePermissionsMatrix,
  role: RoleId,
  module: ModuleId,
  action: PermissionAction,
): RolePermissionsMatrix {
  const next = normalizeRolePermissions(matrix);
  const current = next[role][module];
  const enabled = !current[action];
  current[action] = enabled;
  if (enabled) current.view = true;
  if (action === "view" && !enabled) {
    for (const otherAction of PERMISSION_ACTIONS) current[otherAction] = false;
  }
  return normalizeRolePermissions(next);
}

export function modulePermissionFromRow(
  row: {
    canView: boolean;
    canCreate: boolean;
    canEdit: boolean;
    canDelete: boolean;
    canAssign: boolean;
  },
): ModulePermission {
  return {
    view: row.canView,
    create: row.canView && row.canCreate,
    edit: row.canView && row.canEdit,
    delete: row.canView && row.canDelete,
    assign: row.canView && row.canAssign,
  };
}

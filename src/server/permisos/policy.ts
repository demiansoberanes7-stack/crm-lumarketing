import { DEFAULT_ROLE_PERMISSIONS } from "@/lib/crm/permissions";
import type {
  ModuleId,
  PermissionAction,
  RolePermissionsMatrix,
} from "@/types/crm";

export const ACCIONES = ["ver", "crear", "editar", "borrar", "exportar", "asignar"] as const;
export type Accion = (typeof ACCIONES)[number];

export const RECURSOS = [
  "propiedad",
  "foto",
  "etiqueta",
  "cliente",
  "lead",
  "visita",
  "renta",
  "contrato",
  "expediente",
  "reporte",
  "usuario",
  "configuracion",
] as const;
export type Recurso = (typeof RECURSOS)[number];

export type RolLumark = "administrador" | "asesor";

export type SesionAutorizacion = {
  userId: string;
  role: string;
  organizationId?: string;
  /** Matriz efectiva cargada desde PostgreSQL. Ausente sólo en pruebas unitarias. */
  permissions?: RolePermissionsMatrix;
};

export type ContextoPropiedad = {
  estado: "borrador" | "activa" | "apartada" | "vendida" | "rentada" | "retirada";
  asignadoAUserId: string | null;
};

/** Traduce la membresía vigente de Better Auth al rol del producto. */
export function normalizarRol(role: string): RolLumark | null {
  switch (role.trim().toLowerCase()) {
    case "owner":
    case "admin":
    case "administrador":
      return "administrador";
    case "member":
    case "asesor":
      return "asesor";
    default:
      return null;
  }
}

const RECURSO_MODULE: Record<Recurso, ModuleId> = {
  propiedad: "propiedades",
  foto: "propiedades",
  etiqueta: "propiedades",
  cliente: "prospectos",
  lead: "prospectos",
  visita: "agenda",
  renta: "rentas",
  contrato: "rentas",
  expediente: "expedientes",
  reporte: "reportes",
  usuario: "roles",
  configuracion: "configuracion",
};

const ACCION_PERMISSION: Record<Accion, PermissionAction> = {
  ver: "view",
  crear: "create",
  editar: "edit",
  borrar: "delete",
  exportar: "view",
  asignar: "assign",
};

/**
 * Autorización de módulo/acción. El owner siempre conserva el control del
 * negocio; el resto de roles usa la matriz efectiva de la sesión. La posesión
 * del recurso y el tenant siguen comprobándose en el servicio correspondiente.
 */
export function tienePermiso(
  sesion: SesionAutorizacion,
  modulo: ModuleId,
  accion: PermissionAction,
): boolean {
  const rol = normalizarRol(sesion.role);
  if (!rol || !sesion.userId) return false;
  if (sesion.role.trim().toLowerCase() === "owner") return true;

  const matrix = sesion.permissions ?? DEFAULT_ROLE_PERMISSIONS;
  return Boolean(matrix[rol]?.[modulo]?.[accion]);
}

/** Adaptador histórico usado por los servicios de propiedades. */
export function puede(
  sesion: SesionAutorizacion,
  accion: Accion,
  recurso: Recurso,
  propiedad?: ContextoPropiedad,
): boolean {
  const modulo = RECURSO_MODULE[recurso];
  if (!tienePermiso(sesion, modulo, ACCION_PERMISSION[accion])) return false;

  if (modulo === "propiedades" && normalizarRol(sesion.role) === "asesor") {
    if ((ACCION_PERMISSION[accion] === "view" || ACCION_PERMISSION[accion] === "edit") && !propiedad) {
      return false;
    }
    if (propiedad) {
      const asignada = propiedad.asignadoAUserId === sesion.userId;
      if (ACCION_PERMISSION[accion] === "view") return propiedad.estado === "activa" || asignada;
      if (ACCION_PERMISSION[accion] === "edit") return asignada;
    }
  }
  return true;
}

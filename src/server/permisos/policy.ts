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

/**
 * Política de servidor inicial. La pertenencia a organización y la asignación
 * deben comprobarse con datos de servidor; este helper nunca sustituye scoped().
 */
export function puede(
  sesion: SesionAutorizacion,
  accion: Accion,
  recurso: Recurso,
  propiedad?: ContextoPropiedad
): boolean {
  const rol = normalizarRol(sesion.role);
  if (!rol || !sesion.userId) return false;
  if (rol === "administrador") return true;

  if (recurso !== "propiedad" || !propiedad) return false;

  const asignada = propiedad.asignadoAUserId === sesion.userId;
  if (accion === "ver") return propiedad.estado === "activa" || asignada;
  if (accion === "editar") return asignada;
  return false;
}

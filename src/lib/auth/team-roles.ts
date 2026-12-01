/** Roles con acceso de administración del equipo (sin elevar sus demás permisos). */
export function canManageTeam(role: string): boolean {
  return role === "owner" || role === "admin";
}

export function teamRoleLabel(role: string): string {
  if (role === "owner") return "Propietario";
  if (role === "admin") return "Administrador";
  return "Miembro";
}

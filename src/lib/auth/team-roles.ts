/** Roles con acceso de administración del equipo (sin elevar sus demás permisos). */
export function canManageTeam(role: string): boolean {
  return role === "owner" || role === "admin";
}

/** Asesores acceden solo a registros propios o que siguen bajo su responsabilidad. */
export function canAccessAssignedRecord(
  role: string,
  userId: string,
  assignedUserId: string | null | undefined,
  _createdBy?: string | null
): boolean {
  return canManageTeam(role) || assignedUserId === userId;
}

export function teamRoleLabel(role: string): string {
  if (role === "owner") return "Propietario";
  if (role === "admin") return "Administrador";
  return "Miembro";
}

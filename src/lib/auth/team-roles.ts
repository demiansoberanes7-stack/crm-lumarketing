/** Roles con acceso de administración del equipo (sin elevar sus demás permisos). */
export function canManageTeam(role: string): boolean {
  return role === "owner" || role === "admin";
}

/**
 * Quién puede cambiar el rol de quién. Un administrador nombra administradores;
 * quitarles el cargo queda en manos del propietario, para que nadie más pueda
 * dejar fuera a los demás. El rol de propietario y el propio no se tocan.
 */
export function canChangeRole(
  actor: { userId: string; role: string },
  target: { userId: string; role: string }
): boolean {
  if (target.userId === actor.userId || target.role === "owner") return false;
  return actor.role === "owner" || (actor.role === "admin" && target.role !== "admin");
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

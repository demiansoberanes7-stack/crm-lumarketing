import { apiError } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import { listProjectMembers } from "@/server/projects/members";

export type DashboardAccess = { userId: string; admin: boolean };

export type DashboardScope = {
  /** Lo que se entrega a las consultas: `admin: false` limita todo a `userId`. */
  access: DashboardAccess;
  /** Solo propietario y administrador pueden elegir a quién ver. */
  canFilter: boolean;
  /** Persona cuyas métricas se muestran; null = todo el negocio. */
  advisorId: string | null;
  advisors: { id: string; name: string }[];
};

/**
 * De quién son las métricas del Dashboard. Se decide aquí, en el servidor: un
 * asesor recibe las suyas pida lo que pida, y un administrador recibe todas o
 * las de la persona elegida en `?asesor=`. Ver a un asesor usa el mismo alcance
 * que tiene ese asesor, así que ambos leen los mismos números.
 */
export async function resolveDashboardScope(
  session: SessionContext,
  requested: string | null,
  /** Las secciones que no pintan la lista de asesores se ahorran leerla. */
  { withAdvisors = true }: { withAdvisors?: boolean } = {}
): Promise<DashboardScope | Response> {
  if (!canManageTeam(session.role)) {
    if (requested && requested !== session.userId) {
      return apiError(403, "forbidden", "Solo puedes consultar tus propias métricas.");
    }
    return {
      access: { userId: session.userId, admin: false },
      canFilter: false,
      advisorId: session.userId,
      advisors: [],
    };
  }
  const advisors = (withAdvisors || requested ? await listProjectMembers(session.organizationId) : []).map((member) => ({
    id: member.userId,
    name: member.name,
  }));
  if (!requested) {
    return { access: { userId: session.userId, admin: true }, canFilter: true, advisorId: null, advisors };
  }
  if (!advisors.some((advisor) => advisor.id === requested)) {
    return apiError(404, "not_found", "Asesor no encontrado");
  }
  return { access: { userId: requested, admin: false }, canFilter: true, advisorId: requested, advisors };
}

import { asc } from "drizzle-orm";
import { apiError, withAuth } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import { getDb, schema } from "@/lib/db";
import { globalChannelEnabled } from "./flag";
import { ensureGlobalChannelSchema } from "./schema";

/** Negocio principal = el más antiguo, igual que en `server/auth/instance-admin`. */
export async function principalOrganizationId(): Promise<string | null> {
  const rows = await getDb()
    .select({ id: schema.organization.id })
    .from(schema.organization)
    .orderBy(asc(schema.organization.createdAt), asc(schema.organization.id))
    .limit(1);
  return rows[0]?.id ?? null;
}

/**
 * Propietario o administrador que está trabajando DENTRO del negocio principal.
 * No basta con pertenecer a él: con otro negocio activo, la sesión es de ese otro.
 */
export async function isPrimaryInstanceAdmin(
  session: Pick<SessionContext, "organizationId" | "role">
): Promise<boolean> {
  return canManageTeam(session.role) && (await principalOrganizationId()) === session.organizationId;
}

/** Guard de todas las rutas del panel. */
export function withPrimaryInstanceAdmin<Args extends unknown[]>(
  handler: (session: SessionContext, ...args: Args) => Promise<Response>
) {
  return withAuth<Args>(async (session, ...args) => {
    if (!globalChannelEnabled()) return apiError(404, "not_found", "Módulo no disponible.");
    if (!(await isPrimaryInstanceAdmin(session))) {
      return apiError(
        403,
        "not_primary_instance_admin",
        "Solo el administrador de la instancia principal puede gestionar canales globales."
      );
    }
    await ensureGlobalChannelSchema();
    return handler(session, ...args);
  });
}

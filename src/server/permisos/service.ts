import { and, eq, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  MODULE_IDS,
  PERMISSION_ACTIONS,
  ROLE_IDS,
  cloneDefaultRolePermissions,
  isModuleId,
  isRoleId,
  modulePermissionFromRow,
  normalizeRolePermissions,
} from "@/lib/crm/permissions";
import type { RoleId, RolePermissionsMatrix } from "@/types/crm";
import { tienePermiso, type SesionAutorizacion } from "@/server/permisos/policy";

export type RolePermissionsSnapshot = {
  matrix: RolePermissionsMatrix;
  persisted: boolean;
  updatedAt: string | null;
};

export type PermissionFailure = {
  ok: false;
  status: number;
  code: string;
  message: string;
};

type PermissionRow = typeof schema.organizationRolePermission.$inferSelect;
type Executor = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

function failure(status: number, code: string, message: string): PermissionFailure {
  return { ok: false, status, code, message };
}

function isMissingTable(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const candidate = current as { code?: unknown; cause?: unknown };
    if (candidate.code === "42P01") return true;
    current = candidate.cause;
  }
  return false;
}

async function readRows(organizationId: string, executor: Executor | ReturnType<typeof getDb> = getDb()) {
  return executor
    .select()
    .from(schema.organizationRolePermission)
    .where(scoped(schema.organizationRolePermission.organizationId, organizationId));
}

function matrixFromRows(rows: PermissionRow[]): RolePermissionsMatrix {
  const matrix = cloneDefaultRolePermissions();
  for (const row of rows) {
    if (!isRoleId(row.role) || !isModuleId(row.module)) continue;
    matrix[row.role][row.module] = modulePermissionFromRow(row);
  }
  return normalizeRolePermissions(matrix);
}

export async function getRolePermissions(organizationId: string): Promise<RolePermissionsSnapshot> {
  try {
    const rows = await readRows(organizationId);
    return {
      matrix: matrixFromRows(rows),
      persisted: true,
      updatedAt: rows.reduce<string | null>(
        (latest, row) => (!latest || row.updatedAt.toISOString() > latest ? row.updatedAt.toISOString() : latest),
        null,
      ),
    };
  } catch (error) {
    if (!isMissingTable(error)) throw error;
    // Compatibilidad de despliegue: sin 0108 la app conserva la política anterior,
    // pero lo declara y bloquea toda escritura RBAC. Nunca se presenta como persistida.
    return { matrix: cloneDefaultRolePermissions(), persisted: false, updatedAt: null };
  }
}

async function auditPermissionChanges(
  tx: Executor,
  organizationId: string,
  actorUserId: string,
  before: RolePermissionsMatrix,
  after: RolePermissionsMatrix,
): Promise<void> {
  const entries: Array<{
    id: string;
    organizationId: string;
    actorUserId: string;
    resourceId: string;
    action: string;
    reason: string;
  }> = [];

  for (const role of ROLE_IDS) {
    for (const moduleId of MODULE_IDS) {
      for (const action of PERMISSION_ACTIONS) {
        const previous = before[role][moduleId][action];
        const next = after[role][moduleId][action];
        if (previous === next) continue;
        entries.push({
          id: newId("accesoBitacora"),
          organizationId,
          actorUserId,
          resourceId: `${role}:${moduleId}`,
          action: `permission_${action}`,
          reason: `${role}/${moduleId}/${action}: ${previous} -> ${next}`,
        });
      }
    }
  }

  if (entries.length > 0) {
    await tx.insert(schema.accesoBitacora).values(
      entries.map((entry) => ({
        ...entry,
        resourceType: "role_permission",
        result: "permitido",
      })),
    );
  }
}

export async function saveRolePermissions(
  organizationId: string,
  actorUserId: string,
  input: RolePermissionsMatrix,
): Promise<{ ok: true; snapshot: RolePermissionsSnapshot } | PermissionFailure> {
  const matrix = normalizeRolePermissions(input);
  try {
    const snapshot = await getDb().transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`rbac:${organizationId}`}, 0))`,
      );
      const rows = await readRows(organizationId, tx);
      const before = matrixFromRows(rows);
      await auditPermissionChanges(tx, organizationId, actorUserId, before, matrix);

      const now = new Date();
      for (const role of ROLE_IDS) {
        for (const moduleId of MODULE_IDS) {
          const permission = matrix[role][moduleId];
          await tx
            .insert(schema.organizationRolePermission)
            .values({
              id: newId("organizationRolePermission"),
              organizationId,
              role,
              module: moduleId,
              canView: permission.view,
              canCreate: permission.create,
              canEdit: permission.edit,
              canDelete: permission.delete,
              canAssign: permission.assign,
              updatedByUserId: actorUserId,
              createdAt: now,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: [
                schema.organizationRolePermission.organizationId,
                schema.organizationRolePermission.role,
                schema.organizationRolePermission.module,
              ],
              set: {
                canView: permission.view,
                canCreate: permission.create,
                canEdit: permission.edit,
                canDelete: permission.delete,
                canAssign: permission.assign,
                updatedByUserId: actorUserId,
                updatedAt: now,
              },
            });
        }
      }

      const savedRows = await readRows(organizationId, tx);
      return {
        matrix: matrixFromRows(savedRows),
        persisted: true,
        updatedAt: now.toISOString(),
      } satisfies RolePermissionsSnapshot;
    });
    return { ok: true, snapshot };
  } catch (error) {
    if (isMissingTable(error)) {
      return failure(503, "migration_required", "La migración 0108 aún no está aplicada en esta base de datos.");
    }
    throw error;
  }
}

export async function resetRolePermissions(
  organizationId: string,
  actorUserId: string,
  session: SesionAutorizacion,
  role?: RoleId,
): Promise<{ ok: true; snapshot: RolePermissionsSnapshot } | PermissionFailure> {
  if (!tienePermiso(session, "roles", "edit")) {
    return failure(403, "forbidden", "No tienes permisos para modificar la matriz de roles.");
  }
  const current = await getRolePermissions(organizationId);
  const next = cloneDefaultRolePermissions();
  if (role) {
    for (const otherRole of ROLE_IDS) {
      if (otherRole !== role) next[otherRole] = current.matrix[otherRole];
    }
  }
  return saveRolePermissions(organizationId, actorUserId, next);
}

export async function setMemberSuspension(
  organizationId: string,
  session: SesionAutorizacion,
  targetUserId: string,
  suspended: boolean,
  reason: string,
): Promise<{ ok: true; changed: boolean; suspended: boolean } | PermissionFailure> {
  if (!tienePermiso(session, "roles", "assign")) {
    return failure(403, "forbidden", "No tienes permisos para cambiar el estado de los integrantes.");
  }
  const cleanReason = reason.trim().slice(0, 500);
  if (suspended && !cleanReason) {
    return failure(422, "reason_required", "Indica un motivo para suspender la membresía.");
  }

  return getDb().transaction(async (tx) => {
    const [target] = await tx
      .select({
        id: schema.member.id,
        userId: schema.member.userId,
        role: schema.member.role,
        suspendedAt: schema.member.suspendedAt,
      })
      .from(schema.member)
      .where(
        and(
          scoped(schema.member.organizationId, organizationId),
          eq(schema.member.userId, targetUserId),
        ),
      )
      .limit(1)
      .for("update");

    if (!target) return failure(404, "not_found", "El integrante no pertenece a esta organización.");
    if (target.userId === session.userId) {
      return failure(409, "self_status_change", "No puedes suspender tu propia membresía.");
    }
    if (target.role.trim().toLowerCase() === "owner") {
      return failure(409, "owner_protected", "El estado del propietario no se puede modificar.");
    }
    const wasSuspended = target.suspendedAt !== null;
    if (wasSuspended === suspended) {
      return { ok: true as const, changed: false, suspended };
    }

    await tx
      .update(schema.member)
      .set(
        suspended
          ? {
              suspendedAt: new Date(),
              suspendedByUserId: session.userId,
              suspensionReason: cleanReason,
            }
          : {
              suspendedAt: null,
              suspendedByUserId: null,
              suspensionReason: null,
            },
      )
      .where(
        and(
          scoped(schema.member.organizationId, organizationId),
          eq(schema.member.id, target.id),
        ),
      );

    if (suspended) {
      // Revoca sólo sesiones de esta organización. Una cuenta con membresías en
      // varios tenants conserva intactas las sesiones de los demás.
      await tx
        .delete(schema.session)
        .where(
          and(
            eq(schema.session.userId, target.userId),
            or(
              isNull(schema.session.activeOrganizationId),
              eq(schema.session.activeOrganizationId, organizationId),
            ),
          ),
        );
    }

    await tx.insert(schema.accesoBitacora).values({
      id: newId("accesoBitacora"),
      organizationId,
      actorUserId: session.userId,
      resourceType: "member",
      resourceId: target.id,
      action: suspended ? "member_suspend" : "member_activate",
      result: "permitido",
      reason: cleanReason || "Membresía reactivada",
    });
    return { ok: true as const, changed: true, suspended };
  });
}

export async function assignMemberRole(
  organizationId: string,
  session: SesionAutorizacion,
  targetUserId: string,
  role: RoleId,
): Promise<{ ok: true; changed: boolean; role: RoleId } | PermissionFailure> {
  if (!tienePermiso(session, "roles", "assign")) {
    return failure(403, "forbidden", "No tienes permisos para asignar roles.");
  }

  try {
    return await getDb().transaction(async (tx) => {
      const [target] = await tx
        .select({
          id: schema.member.id,
          userId: schema.member.userId,
          role: schema.member.role,
        })
        .from(schema.member)
        .where(
          and(
            scoped(schema.member.organizationId, organizationId),
            eq(schema.member.userId, targetUserId),
          ),
        )
        .limit(1)
        .for("update");

      if (!target) return failure(404, "not_found", "El integrante no pertenece a esta organización.");
      if (target.userId === session.userId) {
        return failure(409, "self_role_change", "No puedes cambiar tu propio rol desde esta pantalla.");
      }
      if (target.role.trim().toLowerCase() === "owner") {
        return failure(409, "owner_protected", "El rol del propietario no se puede modificar.");
      }

      const storedRole = role === "administrador" ? "admin" : "member";
      if (target.role === storedRole) return { ok: true as const, changed: false, role };

      await tx
        .update(schema.member)
        .set({ role: storedRole })
        .where(
          and(
            scoped(schema.member.organizationId, organizationId),
            eq(schema.member.id, target.id),
          ),
        );
      await tx.insert(schema.accesoBitacora).values({
        id: newId("accesoBitacora"),
        organizationId,
        actorUserId: session.userId,
        resourceType: "member",
        resourceId: target.id,
        action: "role_change",
        result: "permitido",
        reason: `${target.role} -> ${storedRole}`,
      });
      return { ok: true as const, changed: true, role };
    });
  } catch (error) {
    throw error;
  }
}

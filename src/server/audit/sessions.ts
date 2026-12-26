import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { SessionContext } from "@/lib/auth/session";
import { AUDIT_ACCESS, describeDevice, deviceName } from "@/lib/audit/catalog";
import { NEW_DEVICE, recordAudit } from "./record";

/** Las propias, siempre. Un administrador no saca al propietario ni a otro administrador. */
export const canClose = (actor: Pick<SessionContext, "userId" | "role">, target: { userId: string; role: string }) =>
  target.userId === actor.userId || actor.role === "owner" || (actor.role === "admin" && target.role === "member");

/** Sesiones vigentes abiertas en este negocio. El token no sale de aquí. */
function openSessions(organizationId: string) {
  return getDb().select({
    id: schema.session.id, userId: schema.session.userId, name: schema.user.name, role: schema.member.role,
    createdAt: schema.session.createdAt, updatedAt: schema.session.updatedAt, ipAddress: schema.session.ipAddress, userAgent: schema.session.userAgent,
  }).from(schema.session)
    .innerJoin(schema.user, eq(schema.user.id, schema.session.userId))
    .innerJoin(schema.member, scoped(schema.member.organizationId, organizationId, eq(schema.member.userId, schema.session.userId)))
    .where(and(gt(schema.session.expiresAt, new Date()), or(
      eq(schema.session.activeOrganizationId, organizationId),
      // Quien fundó el negocio abrió su sesión antes de que existiera: no trae negocio
      // activo y entra al suyo. Si pertenece a varios no se sabe a cuál, y no se lista.
      and(isNull(schema.session.activeOrganizationId), sql`(select count(*) from ${schema.member} m where m.user_id = ${schema.session.userId}) = 1`)
    )))
    .orderBy(desc(schema.session.updatedAt)).limit(500);
}

export async function listSessions(actor: SessionContext, currentId: string | null) {
  const event = schema.auditEvent;
  const [rows, unusual] = await Promise.all([
    openSessions(actor.organizationId),
    getDb().select({ userId: event.actorUserId, userAgent: event.userAgent, at: event.createdAt }).from(event)
      .where(scoped(event.organizationId, actor.organizationId, and(eq(event.action, "entrar"), eq(event.detail, NEW_DEVICE))))
      .orderBy(desc(event.createdAt)).limit(200),
  ]);
  return rows.map((row) => ({
    id: row.id, userId: row.userId, name: row.name, role: row.role, ...describeDevice(row.userAgent), ip: row.ipAddress || null,
    startedAt: row.createdAt.toISOString(), lastSeenAt: row.updatedAt.toISOString(), current: row.id === currentId, canClose: canClose(actor, row),
    unusual: unusual.some((item) => item.userId === row.userId && deviceName(item.userAgent) === deviceName(row.userAgent) && Math.abs(item.at.getTime() - row.createdAt.getTime()) < 60_000),
  }));
}

/**
 * Borra la sesión de la base: la siguiente petición de ese equipo ya no entra,
 * porque la sesión se lee de ahí en cada una. La actual no se cierra sola.
 */
export async function closeSessions(actor: SessionContext, currentId: string | null, pick: { sessionId?: string; userId?: string }, headers: Headers): Promise<number> {
  const rows = (await openSessions(actor.organizationId)).filter((row) =>
    row.id !== currentId && canClose(actor, row) && (pick.sessionId ? row.id === pick.sessionId : row.userId === pick.userId));
  if (rows.length === 0) return 0;
  await getDb().delete(schema.session).where(inArray(schema.session.id, rows.map((row) => row.id)));
  await recordAudit({
    organizationId: actor.organizationId, actorUserId: actor.userId, actorRole: actor.visiting ? "soporte" : actor.role, module: AUDIT_ACCESS,
    action: "cerrar_sesion", recordId: rows[0]!.userId, recordLabel: rows[0]!.name,
    detail: rows.length === 1 ? deviceName(rows[0]!.userAgent) : `${rows.length} sesiones`, headers,
  });
  return rows.length;
}

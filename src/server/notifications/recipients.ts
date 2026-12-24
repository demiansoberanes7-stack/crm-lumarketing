import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { canManageTeam } from "@/lib/auth/team-roles";
import type { RuleRecipients, Scope } from "@/lib/notifications/catalog";
import { primaryInstance } from "@/server/auth/on-signup";
import type { Subject } from "./subjects";

type Executor = Pick<ReturnType<typeof getDb>, "select">;
export type TeamMember = { userId: string; role: string };

export async function teamOf(db: Executor, organizationId: string): Promise<TeamMember[]> {
  return db.select({ userId: schema.member.userId, role: schema.member.role }).from(schema.member)
    .where(eq(schema.member.organizationId, organizationId));
}

/**
 * Un asesor solo recibe avisos de registros suyos, aunque una regla o un grupo
 * lo incluya. Los eventos sin registro (una conexión caída) no traen datos de
 * clientes: ahí basta con que administración lo haya elegido.
 */
export function canReceive(member: TeamMember, subject: Subject): boolean {
  if (canManageTeam(member.role)) return true;
  if (subject.adminOnly) return false;
  return subject.open === true || subject.owners.includes(member.userId);
}

/** A quién va un aviso. Si no queda nadie que pueda verlo, responde administración. */
export function pickRecipients(input: { recipients: RuleRecipients; groupMembers: string[]; team: TeamMember[]; subject: Subject; actorUserId: string | null }): string[] {
  const { recipients, team, subject } = input;
  const admins = team.filter((member) => canManageTeam(member.role)).map((member) => member.userId);
  const wanted = new Set([
    // La persona responsable es una sola: la primera de quienes tienen el registro.
    ...(recipients.responsible ? subject.owners.slice(0, 1) : []),
    ...(recipients.admins ? admins : []),
    ...input.groupMembers,
    ...recipients.userIds,
  ]);
  const allowed = team.filter((member) => wanted.has(member.userId) && canReceive(member, subject)).map((member) => member.userId);
  const chosen = allowed.length > 0 ? allowed : admins;
  // Quien hizo el cambio ya lo sabe.
  return chosen.filter((userId) => userId !== input.actorUserId);
}

export async function resolveRecipients(db: Executor, input: {
  organizationId: string; scope: Scope; recipients: RuleRecipients; subject: Subject; actorUserId: string | null;
}): Promise<string[]> {
  if (input.scope === "plataforma") {
    const primary = await primaryInstance();
    return primary && primary.organizationId === input.organizationId ? [primary.ownerUserId] : [];
  }
  const team = await teamOf(db, input.organizationId);
  const groupMembers = input.recipients.groupIds.length === 0 ? [] : await db
    .select({ userId: schema.notificationGroupMember.userId }).from(schema.notificationGroupMember)
    .where(scoped(schema.notificationGroupMember.organizationId, input.organizationId, inArray(schema.notificationGroupMember.groupId, input.recipients.groupIds)));
  return pickRecipients({ ...input, groupMembers: groupMembers.map((row) => row.userId), team });
}

/** Se vuelve a preguntar al entregar: entre medio pudo perder el acceso. */
export async function stillAllowed(organizationId: string, scope: Scope, userId: string, subject: Subject): Promise<boolean> {
  if (scope === "plataforma") return (await primaryInstance())?.ownerUserId === userId;
  const [member] = await getDb().select({ userId: schema.member.userId, role: schema.member.role }).from(schema.member)
    .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.userId, userId))).limit(1);
  return member ? canReceive(member, subject) : false;
}

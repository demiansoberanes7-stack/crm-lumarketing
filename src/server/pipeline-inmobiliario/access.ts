import { and, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { PIPELINE_INMOBILIARIO_KEY } from "@/lib/pipeline-inmobiliario/stages";

export type SessionLike = {
  userId: string;
  organizationId: string;
  role?: string | null;
};

type SelectDb = Pick<ReturnType<typeof getDb>, "select">;

/** Roles administrativos aceptados por el contrato comercial. */
export function isAdminRole(role?: string | null): boolean {
  const normalized = role?.trim().toLowerCase();
  return normalized === "owner" || normalized === "admin" || normalized === "administrador";
}

/**
 * Una fila por lead con su última asignación. La secuencia monotónica de
 * PostgreSQL, no el reloj del cliente, determina el propietario actual; el id
 * sólo estabiliza el orden dentro de la misma secuencia.
 */
export function latestAssignments(db: SelectDb, organizationId: string) {
  return db
    .select({
      leadId: schema.leadAsignacionEvento.leadId,
      assignedUserId: schema.leadAsignacionEvento.assignedUserId,
      rank: sql<number>`row_number() over (
        partition by ${schema.leadAsignacionEvento.leadId}
        order by ${schema.leadAsignacionEvento.sequence} desc, ${schema.leadAsignacionEvento.id} desc
      )`.as("rank"),
    })
    .from(schema.leadAsignacionEvento)
    .where(scoped(schema.leadAsignacionEvento.organizationId, organizationId))
    .as("current_lead_assignment");
}

export async function getCurrentAssignment(
  organizationId: string,
  leadId: string,
  db: SelectDb = getDb()
) {
  const [assignment] = await db
    .select({
      id: schema.leadAsignacionEvento.id,
      leadId: schema.leadAsignacionEvento.leadId,
      assignedUserId: schema.leadAsignacionEvento.assignedUserId,
      assignedByUserId: schema.leadAsignacionEvento.assignedByUserId,
      createdAt: schema.leadAsignacionEvento.createdAt,
    })
    .from(schema.leadAsignacionEvento)
    .where(
      scoped(
        schema.leadAsignacionEvento.organizationId,
        organizationId,
        eq(schema.leadAsignacionEvento.leadId, leadId)
      )
    )
    .orderBy(
      desc(schema.leadAsignacionEvento.sequence),
      desc(schema.leadAsignacionEvento.id)
    )
    .limit(1);
  return assignment ?? null;
}

/** El general sigue accesible para no romper el CRM heredado. */
const ASSIGNABLE_PIPELINES = ["general", PIPELINE_INMOBILIARIO_KEY];

export async function canAccessLead(
  session: SessionLike,
  leadId: string,
  db: SelectDb = getDb()
): Promise<boolean> {
  if (isAdminRole(session.role)) return true;
  const [lead] = await db
    .select({ pipelineKey: schema.pipelineStage.pipelineKey })
    .from(schema.lead)
    .innerJoin(
      schema.pipelineStage,
      and(
        eq(schema.pipelineStage.id, schema.lead.stageId),
        eq(schema.pipelineStage.organizationId, session.organizationId)
      )
    )
    .where(
      scoped(
        schema.lead.organizationId,
        session.organizationId,
        eq(schema.lead.id, leadId)
      )
    )
    .limit(1);
  if (!lead || !ASSIGNABLE_PIPELINES.includes(lead.pipelineKey)) return false;
  const assignment = await getCurrentAssignment(session.organizationId, leadId, db);
  return assignment?.assignedUserId === session.userId;
}

/**
 * Condición SQL para el listado de contactos. EXISTS evita construir un IN con
 * todos los ids del negocio y aplica el ownership antes del LIMIT.
 */
export function contactAccessCondition(session: SessionLike): SQL | undefined {
  if (isAdminRole(session.role)) return undefined;
  const db = getDb();
  const latest = latestAssignments(db, session.organizationId);
  const accessible = db
    .select({ contactId: schema.lead.contactId })
    .from(schema.lead)
    .innerJoin(
      schema.pipelineStage,
      and(
        eq(schema.pipelineStage.id, schema.lead.stageId),
        eq(schema.pipelineStage.organizationId, session.organizationId)
      )
    )
    .innerJoin(
      latest,
      and(
        eq(latest.leadId, schema.lead.id),
        eq(latest.rank, 1)
      )
    )
    .where(
      scoped(
        schema.lead.organizationId,
        session.organizationId,
        eq(schema.lead.contactId, schema.contact.id),
        eq(latest.assignedUserId, session.userId),
        inArray(schema.pipelineStage.pipelineKey, ASSIGNABLE_PIPELINES)
      )
    );
  return sql`exists (${accessible})`;
}

export async function canAccessContact(
  session: SessionLike,
  contactId: string
): Promise<boolean> {
  const [contact] = await getDb()
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        session.organizationId,
        eq(schema.contact.id, contactId),
        contactAccessCondition(session)
      )
    )
    .limit(1);
  return Boolean(contact);
}

export type AssignmentTargetResult =
  | { ok: true; userId: string }
  | { ok: false; code: "forbidden" | "member_not_found"; message: string };

/** Resuelve el asesor del alta sin confiar en advisorUserId del navegador. */
export async function resolveAssignmentTarget(input: {
  session: SessionLike;
  requestedUserId?: string | null;
}): Promise<AssignmentTargetResult> {
  const admin = isAdminRole(input.session.role);
  const requested = input.requestedUserId?.trim() || null;
  if (!admin && requested && requested !== input.session.userId) {
    return {
      ok: false,
      code: "forbidden",
      message: "Un asesor sólo puede asignarse sus propios leads",
    };
  }
  const userId = requested ?? input.session.userId;
  const [member] = await getDb()
    .select({ userId: schema.member.userId })
    .from(schema.member)
    .where(
      scoped(
        schema.member.organizationId,
        input.session.organizationId,
        eq(schema.member.userId, userId),
        isNull(schema.member.suspendedAt)
      )
    )
    .limit(1);
  if (!member) {
    return {
      ok: false,
      code: "member_not_found",
      message: "El asesor debe ser miembro de esta organización",
    };
  }
  return { ok: true, userId };
}

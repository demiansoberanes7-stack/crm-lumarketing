import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { moveLeadToStage } from "@/server/leads/stage-history";
import { INMOBILIARIO_STAGES, PIPELINE_INMOBILIARIO_KEY, canAdvance, isTerminal, stageIndex } from "@/lib/pipeline-inmobiliario/stages";
import type { LossReason } from "@/lib/types";

export class PipelineInmobiliarioError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

type SessionLike = { userId: string; role?: string | null; organizationId: string };
const isAdmin = (s: SessionLike) => s.role === "owner" || s.role === "admin";

export async function ensureInmobiliarioStages(organizationId: string) {
  const db = getDb();
  const existing = await db.select().from(schema.pipelineStage).where(
    scoped(schema.pipelineStage.organizationId, organizationId, eq(schema.pipelineStage.pipelineKey, PIPELINE_INMOBILIARIO_KEY))
  ).orderBy(asc(schema.pipelineStage.position));
  const byKey = new Map(existing.map((s) => [s.stageKey, s]));
  const missing = INMOBILIARIO_STAGES.filter((s) => !byKey.has(s.key));
  if (missing.length) {
    await db.insert(schema.pipelineStage).values(missing.map((s) => ({
      id: newId("pipelineStage"), organizationId, name: s.name, position: s.position, kind: s.kind,
      pipelineKey: PIPELINE_INMOBILIARIO_KEY, stageKey: s.key,
    })));
  }
  return db.select().from(schema.pipelineStage).where(
    scoped(schema.pipelineStage.organizationId, organizationId, eq(schema.pipelineStage.pipelineKey, PIPELINE_INMOBILIARIO_KEY))
  ).orderBy(asc(schema.pipelineStage.position));
}

async function getLeadOrThrow(organizationId: string, leadId: string) {
  const db = getDb();
  const [row] = await db.select({ lead: schema.lead, stage: schema.pipelineStage }).from(schema.lead)
    .innerJoin(schema.pipelineStage, eq(schema.lead.stageId, schema.pipelineStage.id))
    .where(scoped(schema.lead.organizationId, organizationId, eq(schema.lead.id, leadId))).limit(1);
  if (!row || row.lead.archivedAt) throw new PipelineInmobiliarioError(404, "lead_not_found", "Lead no encontrado");
  return row;
}

export async function getLeadDetail(organizationId: string, leadId: string) {
  const { lead, stage } = await getLeadOrThrow(organizationId, leadId);
  const now = new Date();
  const db = getDb();
  const bookings = await db.select().from(schema.booking)
    .where(scoped(schema.booking.organizationId, organizationId, eq(schema.booking.leadId, leadId)))
    .orderBy(asc(schema.booking.scheduledAt));
  let asignaciones: Record<string, unknown>[] = [];
  try {
    // La tabla leadAsignacionEvento puede no existir en todos los entornos
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tbl = (schema as Record<string, any>).leadAsignacionEvento;
    if (tbl) {
      asignaciones = await db.select().from(tbl as never)
          .where(scoped(tbl.organizationId, organizationId, eq(tbl.leadId, leadId)))
          .orderBy(asc(tbl.createdAt));
    }
  } catch {}
  return {
    lead, stage,
    bookings: bookings.map((b) => ({ ...b, computedStatus: b.status === "aprobada" && b.scheduledAt < now ? "retrasada" : b.status })),
    asignaciones,
  };
}

async function moveToKey(input: { session: SessionLike; leadId: string; toStageKey: string; lossReason?: LossReason | null; lossNote?: string | null }) {
  const orgId = input.session.organizationId;
  await ensureInmobiliarioStages(orgId);
  const { stage } = await getLeadOrThrow(orgId, input.leadId);
  const fromKey = stage.stageKey || "";
  if (stage.pipelineKey !== PIPELINE_INMOBILIARIO_KEY) throw new PipelineInmobiliarioError(422, "not_inmobiliario", "Lead fuera de pipeline inmobiliario");
  const db = getDb();
  const [target] = await db.select().from(schema.pipelineStage).where(scoped(schema.pipelineStage.organizationId, orgId, and(eq(schema.pipelineStage.pipelineKey, PIPELINE_INMOBILIARIO_KEY), eq(schema.pipelineStage.stageKey, input.toStageKey)))).limit(1);
  if (!target) throw new PipelineInmobiliarioError(422, "stage_not_found", "Etapa destino no encontrada");
  if (isTerminal(fromKey)) throw new PipelineInmobiliarioError(409, "terminal_stage", "La etapa actual es terminal");
  const fromIdx = stageIndex(fromKey), toIdx = stageIndex(input.toStageKey);
  if (toIdx < 0) throw new PipelineInmobiliarioError(422, "invalid_stage", "Etapa destino inválida");
  if (toIdx < fromIdx) {
    if (!isAdmin(input.session)) throw new PipelineInmobiliarioError(403, "admin_only", "Solo administrador puede retroceder etapa");
  } else if (!canAdvance(fromKey, input.toStageKey)) {
    throw new PipelineInmobiliarioError(422, "invalid_transition", "La transición no está permitida");
  }
  const moved = await moveLeadToStage({ organizationId: orgId, leadId: input.leadId, toStageId: target.id, actorUserId: input.session.userId, source: "dueno", lossReason: (input.lossReason as LossReason) ?? null, lossNote: input.lossNote ?? null });
  if (!moved.ok) throw new PipelineInmobiliarioError(422, moved.reason, "No se pudo mover el lead");
  return moved;
}

export async function avanzarLead(input: { session: SessionLike; leadId: string; toStageKey: string }) {
  if (input.toStageKey === "perdido") throw new PipelineInmobiliarioError(422, "loss_reason_required", "Use /perder con lossReason");
  return moveToKey(input);
}
export async function perderLead(input: { session: SessionLike; leadId: string; lossReason: LossReason; lossNote?: string | null }) {
  if (!input.lossReason) throw new PipelineInmobiliarioError(422, "loss_reason_required", "Falta motivo de pérdida");
  return moveToKey({ ...input, toStageKey: "perdido", lossReason: input.lossReason });
}
export async function ganarLead(input: { session: SessionLike; leadId: string }) {
  return moveToKey({ ...input, toStageKey: "cerrado_ganado" });
}
export async function asignarLead(input: { session: SessionLike; leadId: string; userId: string }) {
  if (!isAdmin(input.session) && input.session.userId !== input.userId) throw new PipelineInmobiliarioError(403, "forbidden", "No autorizado para asignar");
  const orgId = input.session.organizationId;
  await getLeadOrThrow(orgId, input.leadId);
  const db = getDb();
  const [member] = await db.select({ id: schema.member.userId }).from(schema.member)
    .where(and(eq(schema.member.organizationId, orgId), eq(schema.member.userId, input.userId))).limit(1);
  if (!member) throw new PipelineInmobiliarioError(422, "member_not_found", "Miembro no encontrado");
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const schemaAny = schema as Record<string, any>;
    if (schemaAny.leadAsignacionEvento) {
      await db.insert(schemaAny.leadAsignacionEvento).values({ id: newId("leadAsignacionEvento"), organizationId: orgId, leadId: input.leadId, assignedUserId: input.userId, assignedByUserId: input.session.userId, createdAt: new Date() });
    }
  } catch {}
  return { ok: true as const, userId: input.userId };
}
export async function bookingVisita(input: { session: SessionLike; leadId: string; scheduledAt: string; durationMinutes?: number; notes?: string | null }) {
  const orgId = input.session.organizationId;
  await getLeadOrThrow(orgId, input.leadId);
  const at = new Date(input.scheduledAt);
  if (Number.isNaN(at.getTime())) throw new PipelineInmobiliarioError(422, "invalid_date", "Fecha inválida");
  const db = getDb();
  const [row] = await db.insert(schema.booking).values({
    id: newId("booking"), organizationId: orgId, leadId: input.leadId, kind: "visita", status: "pendiente", source: "manual",
    scheduledAt: at, durationMinutes: input.durationMinutes ?? 60, notes: input.notes ?? null, isTest: false,
  }).returning();
  return { ok: true as const, booking: { ...row, computedStatus: "pendiente" } };
}

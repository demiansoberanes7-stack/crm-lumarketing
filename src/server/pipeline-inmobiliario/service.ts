import {
  and,
  asc,
  desc,
  eq,
  isNotNull,
  isNull,
  sql,
} from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  INMOBILIARIO_STAGES,
  PIPELINE_INMOBILIARIO_KEY,
  canAdvance,
  isTerminal,
  stageIndex,
} from "@/lib/pipeline-inmobiliario/stages";
import type { LossReason } from "@/lib/types";
import {
  canAccessLead,
  getCurrentAssignment,
  isAdminRole,
  latestAssignments,
  type SessionLike,
} from "@/server/pipeline-inmobiliario/access";
import {
  dispatchLeadMovedEffects,
  moveLeadToStage,
} from "@/server/leads/stage-history";
import {
  emitLeadFieldChanges,
  notifyConversationUpdated,
  updateLead,
} from "@/server/leads/service";
import { createVisita, VisitaError } from "@/server/visitas/service";

export class PipelineInmobiliarioError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

// Conexión o transacción; los guards de acceso y la escritura comparten lock.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DbOrTx = any;

const LOSS_REASONS = new Set<LossReason>([
  "precio",
  "no_es_perfil",
  "sin_presupuesto",
  "eligio_otro",
  "nunca_contesto",
  "otro",
]);

export async function ensureInmobiliarioStages(organizationId: string) {
  const db = getDb();
  const existing = await db
    .select()
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        organizationId,
        eq(schema.pipelineStage.pipelineKey, PIPELINE_INMOBILIARIO_KEY)
      )
    )
    .orderBy(asc(schema.pipelineStage.position));
  const byKey = new Map(existing.map((stage) => [stage.stageKey, stage]));
  const missing = INMOBILIARIO_STAGES.filter((stage) => !byKey.has(stage.key));
  if (missing.length) {
    await db
      .insert(schema.pipelineStage)
      .values(
        missing.map((stage) => ({
          id: newId("pipelineStage"),
          organizationId,
          name: stage.name,
          position: stage.position,
          kind: stage.kind,
          pipelineKey: PIPELINE_INMOBILIARIO_KEY,
          stageKey: stage.key,
        }))
      )
      .onConflictDoNothing({
        target: [
          schema.pipelineStage.organizationId,
          schema.pipelineStage.pipelineKey,
          schema.pipelineStage.stageKey,
        ],
      });
  }
  return db
    .select()
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        organizationId,
        eq(schema.pipelineStage.pipelineKey, PIPELINE_INMOBILIARIO_KEY)
      )
    )
    .orderBy(asc(schema.pipelineStage.position));
}

async function getLeadOrThrow(
  organizationId: string,
  leadId: string,
  db: DbOrTx = getDb(),
  lock = false
) {
  if (lock) {
    // El candado va en una sentencia sin JOIN. Bajo READ COMMITTED, PostgreSQL
    // puede devolver cero filas de un SELECT ... JOIN ... FOR UPDATE que espera
    // a otra transacción y ésta cambia justo stage_id; eso se manifiesta como
    // un 404 falso. Tras esperar el lock, una segunda sentencia ya ve la etapa
    // confirmada y puede responder el conflicto correcto.
    const [locked] = await db
      .select({ id: schema.lead.id, archivedAt: schema.lead.archivedAt })
      .from(schema.lead)
      .where(scoped(schema.lead.organizationId, organizationId, eq(schema.lead.id, leadId)))
      .limit(1)
      .for("update");
    if (!locked || locked.archivedAt) {
      throw new PipelineInmobiliarioError(404, "lead_not_found", "Lead no encontrado");
    }
  }

  const query = db
    .select({
      lead: schema.lead,
      stage: schema.pipelineStage,
      contact: schema.contact,
    })
    .from(schema.lead)
    .innerJoin(
      schema.pipelineStage,
      and(
        eq(schema.pipelineStage.id, schema.lead.stageId),
        eq(schema.pipelineStage.organizationId, organizationId)
      )
    )
    .innerJoin(
      schema.contact,
      and(
        eq(schema.contact.id, schema.lead.contactId),
        eq(schema.contact.organizationId, organizationId)
      )
    )
    .where(
      scoped(
        schema.lead.organizationId,
        organizationId,
        eq(schema.lead.id, leadId)
      )
    )
    .limit(1);
  const [row] = await query;
  if (!row || row.lead.archivedAt) {
    throw new PipelineInmobiliarioError(404, "lead_not_found", "Lead no encontrado");
  }
  return row;
}

async function getAccessibleLeadOrThrow(session: SessionLike, leadId: string) {
  const row = await getLeadOrThrow(session.organizationId, leadId);
  if (!(await canAccessLead(session, leadId))) {
    throw new PipelineInmobiliarioError(403, "forbidden", "Lead no asignado a este asesor");
  }
  return row;
}

/** Tablero inmobiliario: el filtro de ownership se aplica en SQL, antes de devolver filas. */
export async function getInmobiliarioBoard(session: SessionLike) {
  const organizationId = session.organizationId;
  const stages = await ensureInmobiliarioStages(organizationId);
  const db = getDb();
  const latest = latestAssignments(db, organizationId);
  // Una conversación por contacto aunque datos históricos o una migración hayan
  // dejado más de una. Sin este ranking, el join multiplica las tarjetas.
  const latestConversation = db
    .select({
      contactId: schema.conversation.contactId,
      id: schema.conversation.id,
      channel: schema.conversation.channel,
      conversationRank: sql<number>`row_number() over (
        partition by ${schema.conversation.contactId}
        order by ${schema.conversation.lastMessageAt} desc nulls last,
                 ${schema.conversation.updatedAt} desc,
                 ${schema.conversation.id} desc
      )`.as("conversation_rank"),
    })
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.isTest, false)
      )
    )
    .as("latest_conversation");
  const ownership = isAdminRole(session.role)
    ? undefined
    : and(eq(latest.rank, 1), eq(latest.assignedUserId, session.userId));

  const rows = await db
    .select({
      lead: schema.lead,
      contact: {
        id: schema.contact.id,
        name: schema.contact.name,
        phone: schema.contact.phone,
        email: schema.contact.email,
        channel: schema.contact.channel,
      },
      stage: {
        id: schema.pipelineStage.id,
        name: schema.pipelineStage.name,
        stageKey: schema.pipelineStage.stageKey,
      },
      advisorUserId: latest.assignedUserId,
      advisorName: schema.user.name,
      conversationId: latestConversation.id,
      conversationChannel: latestConversation.channel,
    })
    .from(schema.lead)
    .innerJoin(
      schema.contact,
      and(
        eq(schema.lead.contactId, schema.contact.id),
        eq(schema.contact.organizationId, organizationId)
      )
    )
    .innerJoin(
      schema.pipelineStage,
      and(
        eq(schema.lead.stageId, schema.pipelineStage.id),
        eq(schema.pipelineStage.organizationId, organizationId),
        eq(schema.pipelineStage.pipelineKey, PIPELINE_INMOBILIARIO_KEY)
      )
    )
    .leftJoin(
      latestConversation,
      and(
        eq(latestConversation.contactId, schema.contact.id),
        eq(latestConversation.conversationRank, 1)
      )
    )
    .leftJoin(
      latest,
      and(eq(latest.leadId, schema.lead.id), eq(latest.rank, 1))
    )
    .leftJoin(schema.user, eq(schema.user.id, latest.assignedUserId))
    .where(
      scoped(
        schema.lead.organizationId,
        organizationId,
        isNull(schema.lead.archivedAt),
        ownership
      )
    )
    .orderBy(
      asc(schema.pipelineStage.position),
      asc(schema.lead.position),
      asc(schema.lead.id)
    );

  return {
    stages: stages.map((stage) => ({
      id: stage.id,
      name: stage.name,
      position: stage.position,
      kind: stage.kind,
      stageKey: stage.stageKey,
      pipelineKey: stage.pipelineKey,
    })),
    leads: rows.map((row) => ({
      id: row.lead.id,
      contactId: row.lead.contactId,
      stageId: row.lead.stageId,
      stageKey: row.stage.stageKey,
      stageName: row.stage.name,
      position: row.lead.position,
      lastActivityAt: row.lead.lastActivityAt?.toISOString() ?? null,
      createdAt: row.lead.createdAt.toISOString(),
      amountCents: row.lead.amountCents,
      currency: row.lead.currency,
      priority: row.lead.priority,
      channel: row.conversationChannel ?? row.contact.channel,
      propertyId: row.lead.propertyId,
      advisorUserId: row.advisorUserId,
      advisorName: row.advisorName,
      contact: {
        id: row.contact.id,
        name: row.contact.name,
        phone: row.contact.phone,
        email: row.contact.email,
      },
      conversationId: row.conversationId,
    })),
  };
}

export async function getLeadDetail(session: SessionLike, leadId: string) {
  const { lead, stage, contact } = await getAccessibleLeadOrThrow(session, leadId);
  const organizationId = session.organizationId;
  const db = getDb();
  const now = new Date();
  const [bookings, assignment, notes, history, loss] = await Promise.all([
    db
      .select()
      .from(schema.booking)
      .where(
        scoped(
          schema.booking.organizationId,
          organizationId,
          eq(schema.booking.leadId, leadId)
        )
      )
      .orderBy(asc(schema.booking.scheduledAt)),
    getCurrentAssignment(organizationId, leadId),
    db
      .select({
        id: schema.contactNote.id,
        body: schema.contactNote.body,
        source: schema.contactNote.source,
        createdBy: schema.contactNote.createdBy,
        createdAt: schema.contactNote.createdAt,
        author: schema.user.name,
      })
      .from(schema.contactNote)
      .leftJoin(schema.user, eq(schema.contactNote.createdBy, schema.user.id))
      .where(
        scoped(
          schema.contactNote.organizationId,
          organizationId,
          eq(schema.contactNote.contactId, lead.contactId)
        )
      )
      .orderBy(desc(schema.contactNote.createdAt), desc(schema.contactNote.id))
      .limit(100),
    db
      .select()
      .from(schema.leadStageEvent)
      .where(
        scoped(
          schema.leadStageEvent.organizationId,
          organizationId,
          eq(schema.leadStageEvent.leadId, leadId)
        )
      )
      .orderBy(asc(schema.leadStageEvent.occurredAt), asc(schema.leadStageEvent.id)),
    db
      .select({
        lossReason: schema.leadStageEvent.lossReason,
        lossNote: schema.leadStageEvent.lossNote,
      })
      .from(schema.leadStageEvent)
      .where(
        scoped(
          schema.leadStageEvent.organizationId,
          organizationId,
          eq(schema.leadStageEvent.leadId, leadId),
          eq(schema.leadStageEvent.toStageKind, "lost"),
          isNotNull(schema.leadStageEvent.lossReason)
        )
      )
      .orderBy(desc(schema.leadStageEvent.occurredAt), desc(schema.leadStageEvent.id))
      .limit(1),
  ]);

  const [advisor] = assignment
    ? await db
        .select({ id: schema.user.id, name: schema.user.name })
        .from(schema.user)
        .where(eq(schema.user.id, assignment.assignedUserId))
        .limit(1)
    : [];

  return {
    lead,
    stage,
    contact,
    propertyId: lead.propertyId,
    advisor: advisor ?? null,
    notes: notes.map((note) => ({
      ...note,
      createdAt: note.createdAt.toISOString(),
    })),
    history: history.map((event) => ({
      ...event,
      occurredAt: event.occurredAt.toISOString(),
      createdAt: event.createdAt.toISOString(),
    })),
    lossReason: loss[0]?.lossReason ?? null,
    lossNote: loss[0]?.lossNote ?? null,
    bookings: bookings.map((booking) => ({
      ...booking,
      computedStatus:
        booking.status === "aprobada" && booking.scheduledAt < now
          ? "retrasada"
          : booking.status,
    })),
    asignaciones: assignment ? [assignment] : [],
  };
}

/** Valida etapa/propiedad antes de crear cualquier contacto u oportunidad. */
export async function validatePipelineCreation(input: {
  organizationId: string;
  stageId?: string;
  pipelineKey?: string;
  propertyId?: string | null;
}) {
  const db = getDb();
  let pipelineKey = input.pipelineKey;
  if (pipelineKey === PIPELINE_INMOBILIARIO_KEY) {
    await ensureInmobiliarioStages(input.organizationId);
  }

  if (input.stageId) {
    const [stage] = await db
      .select({
        id: schema.pipelineStage.id,
        kind: schema.pipelineStage.kind,
        pipelineKey: schema.pipelineStage.pipelineKey,
      })
      .from(schema.pipelineStage)
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          input.organizationId,
          eq(schema.pipelineStage.id, input.stageId)
        )
      )
      .limit(1);
    if (
      !stage ||
      (stage.kind !== "open" && stage.kind !== "qualified") ||
      (pipelineKey && stage.pipelineKey !== pipelineKey)
    ) {
      throw new PipelineInmobiliarioError(
        422,
        "invalid_stage",
        "La etapa no existe en este pipeline o no admite prospectos nuevos"
      );
    }
    pipelineKey = stage.pipelineKey;
    if (pipelineKey === PIPELINE_INMOBILIARIO_KEY) {
      await ensureInmobiliarioStages(input.organizationId);
    }
  }

  if (input.propertyId) {
    const [property] = await db
      .select({ id: schema.property.id })
      .from(schema.property)
      .where(
        scoped(
          schema.property.organizationId,
          input.organizationId,
          eq(schema.property.id, input.propertyId)
        )
      )
      .limit(1);
    if (!property) {
      throw new PipelineInmobiliarioError(
        422,
        "invalid_property",
        "La propiedad no existe en esta organización"
      );
    }
  }

  return { stageId: input.stageId, pipelineKey, propertyId: input.propertyId ?? null };
}

function validateStageTransition(input: {
  session: SessionLike;
  from: typeof schema.pipelineStage.$inferSelect;
  to: typeof schema.pipelineStage.$inferSelect;
  lossReason?: LossReason | null;
  allowSame?: boolean;
}) {
  if (input.from.id === input.to.id && input.allowSame !== false) return;
  if (input.from.pipelineKey !== PIPELINE_INMOBILIARIO_KEY) return;

  if (isTerminal(input.from.stageKey)) {
    throw new PipelineInmobiliarioError(
      409,
      "terminal_stage",
      "La etapa actual es terminal y no puede cambiar"
    );
  }
  const from = stageIndex(input.from.stageKey);
  const to = stageIndex(input.to.stageKey);
  if (from < 0 || to < 0) {
    throw new PipelineInmobiliarioError(422, "invalid_stage", "Etapa inmobiliaria inválida");
  }
  if (to < from && !isAdminRole(input.session.role)) {
    throw new PipelineInmobiliarioError(
      403,
      "admin_only",
      "Sólo un administrador puede retroceder la etapa"
    );
  }
  if (to >= from && !canAdvance(input.from.stageKey, input.to.stageKey)) {
    throw new PipelineInmobiliarioError(
      422,
      "invalid_transition",
      "La transición no está permitida"
    );
  }
  if (input.to.stageKey === "perdido") {
    if (!input.lossReason || !LOSS_REASONS.has(input.lossReason)) {
      throw new PipelineInmobiliarioError(
        422,
        "loss_reason_required",
        "Falta un motivo válido de pérdida"
      );
    }
  }
}

async function moveToKey(input: {
  session: SessionLike;
  leadId: string;
  toStageKey: string;
  lossReason?: LossReason | null;
  lossNote?: string | null;
}) {
  const organizationId = input.session.organizationId;
  const db = getDb();
  const moved = await db.transaction(async (tx) => {
    // Igual que el PATCH: autorizar y mover bajo el mismo lock del lead evita
    // que una reasignación concurrente deje al último asesor en mover la tarjeta.
    const current = await getLeadOrThrow(organizationId, input.leadId, tx, true);
    if (!isAdminRole(input.session.role)) {
      const assignment = await getCurrentAssignment(organizationId, input.leadId, tx);
      if (
        current.stage.pipelineKey !== PIPELINE_INMOBILIARIO_KEY ||
        assignment?.assignedUserId !== input.session.userId
      ) {
        throw new PipelineInmobiliarioError(
          403,
          "forbidden",
          "Lead no asignado a este asesor"
        );
      }
    }

    const from = current.stage;
    if (from.pipelineKey !== PIPELINE_INMOBILIARIO_KEY) {
      throw new PipelineInmobiliarioError(
        422,
        "not_inmobiliario",
        "Lead fuera del pipeline inmobiliario"
      );
    }
    const [target] = await tx
      .select()
      .from(schema.pipelineStage)
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          organizationId,
          and(
            eq(schema.pipelineStage.pipelineKey, PIPELINE_INMOBILIARIO_KEY),
            eq(schema.pipelineStage.stageKey, input.toStageKey)
          )
        )
      )
      .limit(1);
    if (!target) {
      throw new PipelineInmobiliarioError(422, "stage_not_found", "Etapa destino no encontrada");
    }
    validateStageTransition({
      session: input.session,
      from,
      to: target,
      lossReason: input.lossReason,
      allowSame: false,
    });
    return moveLeadToStage({
      organizationId,
      leadId: input.leadId,
      toStageId: target.id,
      actorUserId: input.session.userId,
      source: "dueno",
      lossReason: input.lossReason ?? null,
      lossNote: input.lossNote ?? null,
      expectedStageId: from.id,
      executor: tx,
      deferSideEffects: true,
    });
  });
  if (!moved.ok) {
    throw new PipelineInmobiliarioError(
      moved.reason === "stage_conflict" ? 409 : 422,
      moved.reason,
      moved.reason === "stage_conflict"
        ? "La etapa cambió durante la operación; vuelve a intentarlo"
        : "No se pudo mover el lead"
    );
  }
  await dispatchLeadMovedEffects(
    {
      organizationId,
      leadId: moved.lead.id,
      toStageId: moved.toStageId,
      actorUserId: input.session.userId,
      source: "dueno",
      lossReason: input.lossReason ?? null,
      lossNote: input.lossNote ?? null,
    },
    moved
  );
  return moved;
}

export async function avanzarLead(input: {
  session: SessionLike;
  leadId: string;
  toStageKey: string;
}) {
  if (input.toStageKey === "perdido") {
    throw new PipelineInmobiliarioError(
      422,
      "loss_reason_required",
      "Use /perder con lossReason"
    );
  }
  return moveToKey(input);
}

export async function perderLead(input: {
  session: SessionLike;
  leadId: string;
  lossReason: LossReason;
  lossNote?: string | null;
}) {
  if (!input.lossReason || !LOSS_REASONS.has(input.lossReason)) {
    throw new PipelineInmobiliarioError(422, "loss_reason_required", "Falta motivo de pérdida");
  }
  return moveToKey({ ...input, toStageKey: "perdido" });
}

export async function ganarLead(input: { session: SessionLike; leadId: string }) {
  return moveToKey({ ...input, toStageKey: "cerrado_ganado" });
}

/** PATCH del tablero: ownership para todos y reglas adicionales en inmobiliario. */
export async function updateLeadFromPipeline(input: {
  session: SessionLike;
  leadId: string;
  stageId?: string;
  position?: number;
  lossReason?: LossReason | null;
  lossNote?: string | null;
  amountCents?: number | null;
  currency?: string | null;
  priority?: "alta" | "media" | "baja" | null;
}) {
  const organizationId = input.session.organizationId;
  const db = getDb();
  const committed = await db.transaction(async (tx) => {
    // El lead queda bloqueado desde la comprobación de ownership hasta el
    // commit. Una reasignación o transición concurrente no puede colarse entre
    // autorizar y persistir.
    const current = await getLeadOrThrow(organizationId, input.leadId, tx, true);
    if (!isAdminRole(input.session.role)) {
      const assignment = await getCurrentAssignment(organizationId, input.leadId, tx);
      if (
        !["general", PIPELINE_INMOBILIARIO_KEY].includes(current.stage.pipelineKey) ||
        assignment?.assignedUserId !== input.session.userId
      ) {
        throw new PipelineInmobiliarioError(
          403,
          "forbidden",
          "Lead no asignado a este asesor"
        );
      }
    }

    if (input.stageId) {
      const [target] = await tx
        .select()
        .from(schema.pipelineStage)
        .where(
          scoped(
            schema.pipelineStage.organizationId,
            organizationId,
            eq(schema.pipelineStage.id, input.stageId)
          )
        )
        .limit(1);
      if (!target || target.pipelineKey !== current.stage.pipelineKey) {
        throw new PipelineInmobiliarioError(
          422,
          "invalid_stage",
          "La etapa no existe o pertenece a otro pipeline"
        );
      }
      validateStageTransition({
        session: input.session,
        from: current.stage,
        to: target,
        lossReason: input.lossReason,
      });
    }

    const result = await updateLead({
      organizationId,
      actorUserId: input.session.userId,
      leadId: input.leadId,
      stageId: input.stageId,
      position: input.position,
      lossReason: input.lossReason ?? null,
      lossNote: input.lossNote ?? null,
      amountCents: input.amountCents,
      currency: input.currency,
      priority: input.priority,
      executor: tx,
      expectedStageId: current.lead.stageId,
      deferSideEffects: true,
    });
    if (!result.ok) {
      const status =
        result.code === "not_found"
          ? 404
          : result.code === "stage_conflict"
            ? 409
            : 422;
      throw new PipelineInmobiliarioError(status, result.code, result.message);
    }
    return { before: current.lead, result };
  });

  emitLeadFieldChanges(organizationId, committed.before, committed.result.lead);
  if (committed.result.changed) {
    await notifyConversationUpdated(organizationId, committed.result.lead.contactId);
  }
  return committed.result;
}

export async function asignarLead(input: {
  session: SessionLike;
  leadId: string;
  userId: string;
}) {
  const admin = isAdminRole(input.session.role);
  if (!admin && input.session.userId !== input.userId) {
    throw new PipelineInmobiliarioError(
      403,
      "forbidden",
      "No autorizado para asignar este lead"
    );
  }
  const organizationId = input.session.organizationId;
  const db = getDb();
  return db.transaction(async (tx) => {
    // Todas las asignaciones futuras del lead esperan este lock. La comprobación
    // de ownership y el append del evento son una sola operación serializable.
    const [row] = await tx
      .select({ lead: schema.lead, stage: schema.pipelineStage })
      .from(schema.lead)
      .innerJoin(
        schema.pipelineStage,
        and(
          eq(schema.pipelineStage.id, schema.lead.stageId),
          eq(schema.pipelineStage.organizationId, organizationId)
        )
      )
      .where(
        scoped(
          schema.lead.organizationId,
          organizationId,
          eq(schema.lead.id, input.leadId)
        )
      )
      .limit(1)
      .for("update");
    if (!row || row.lead.archivedAt) {
      throw new PipelineInmobiliarioError(404, "lead_not_found", "Lead no encontrado");
    }
    if (!admin) {
      const current = await getCurrentAssignment(organizationId, input.leadId, tx);
      if (
        !["general", PIPELINE_INMOBILIARIO_KEY].includes(row.stage.pipelineKey) ||
        current?.assignedUserId !== input.session.userId
      ) {
        throw new PipelineInmobiliarioError(
          403,
          "forbidden",
          "El lead no está asignado actualmente a este asesor"
        );
      }
    }
    const [member] = await tx
      .select({ userId: schema.member.userId })
      .from(schema.member)
      .where(
        scoped(
          schema.member.organizationId,
          organizationId,
          eq(schema.member.userId, input.userId),
          isNull(schema.member.suspendedAt)
        )
      )
      .limit(1);
    if (!member) {
      throw new PipelineInmobiliarioError(
        422,
        "member_not_found",
        "El asesor debe ser miembro de esta organización"
      );
    }
    const [event] = await tx
      .insert(schema.leadAsignacionEvento)
      .values({
        id: newId("leadAsignacionEvento"),
        organizationId,
        leadId: input.leadId,
        assignedUserId: input.userId,
        assignedByUserId: input.session.userId,
        createdAt: new Date(),
      })
      .returning();
    if (!event) {
      throw new PipelineInmobiliarioError(
        500,
        "assignment_failed",
        "No se pudo persistir la asignación"
      );
    }
    return { ok: true as const, userId: input.userId, assignment: event };
  });
}

export async function bookingVisita(input: {
  session: SessionLike;
  leadId: string;
  scheduledAt: string;
  durationMinutes?: number;
  notes?: string | null;
}) {
  const { lead } = await getAccessibleLeadOrThrow(input.session, input.leadId);
  if (!lead.propertyId) {
    throw new PipelineInmobiliarioError(422, "property_required", "La visita necesita una propiedad asociada al prospecto");
  }
  const assignment = await getCurrentAssignment(input.session.organizationId, input.leadId);
  try {
    const result = await createVisita(input.session.organizationId, {
      userId: input.session.userId,
      role: input.session.role ?? "member",
    }, {
      propertyId: lead.propertyId,
      leadId: lead.id,
      advisorUserId: assignment?.assignedUserId ?? input.session.userId,
      kind: "visita",
      scheduledAt: new Date(input.scheduledAt),
      durationMinutes: input.durationMinutes ?? 60,
      notes: input.notes ?? null,
    });
    return { ok: true as const, ...result, booking: { id: result.bookingId } };
  } catch (error) {
    if (error instanceof VisitaError) {
      const status = error.code === "not_found" ? 404 : error.code === "forbidden" ? 403 : error.code === "slot_taken" ? 409 : 422;
      throw new PipelineInmobiliarioError(status, error.code, error.message);
    }
    throw error;
  }
}

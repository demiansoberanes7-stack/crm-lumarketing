import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { LossReason, StageChangeSource, StageKind } from "@/lib/types";
import { publishWebhook } from "@/server/webhooks/dispatcher";

/**
 * La ÚNICA puerta que escribe `lead.stage_id`.
 *
 * Regla dura: mover un lead y registrar el movimiento son
 * la misma operación, en la misma transacción. Hoy hay cuatro caminos que
 * cambian de etapa (el dueño arrastra, el bot avanza, el agente in-process, la
 * reubicación al borrar una etapa); si cada uno copiara el "anota el evento",
 * el quinto que alguien agregue lo olvidaría. Y olvidarlo NO truena: solo hace
 * que las gráficas mientan meses después.
 *
 * Un unit test de vigilancia (`tests/unit/stage-history-guard.test.ts`) escanea
 * `src/` y falla si aparece una escritura de `stageId` fuera de este archivo.
 * No lo "arregles" moviendo el UPDATE a otro lado: es un guardarraíl.
 */

type LeadRow = typeof schema.lead.$inferSelect;
// Conexión o transacción; el caller que crea el lead puede incluir su bitácora.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DbOrTx = any;

export type MoveResult =
  | {
      ok: true;
      lead: LeadRow;
      changed: boolean;
      fromStageId: string | null;
      fromStageName: string | null;
      toStageId: string;
      toStageName: string;
      toStageKind: StageKind;
      movedArchivedLead: boolean;
    }
  | {
      ok: false;
      reason:
        | "lead_not_found"
        | "stage_not_found"
        | "loss_reason_required"
        | "stage_conflict";
    };

export type MoveInput = {
  organizationId: string;
  leadId: string;
  toStageId: string;
  /** Posición dentro de la columna destino. */
  position?: number;
  /** Quién lo movió; NULL cuando no fue una persona. */
  actorUserId?: string | null;
  source: StageChangeSource;
  /** Obligatorio al ENTRAR a una etapa perdida. */
  lossReason?: LossReason | null;
  lossNote?: string | null;
  /** Por defecto, ahora. */
  occurredAt?: Date;
  /** Solo la reubicación sistémica al borrar una etapa mueve leads archivados. */
  allowArchived?: boolean;
  /**
   * Otros campos del lead que se escriben en el MISMO update. Existe para que
   * el PATCH del Pipeline no tenga que hacer dos viajes cuando el dueño mueve
   * la tarjeta y toca el monto en la misma acción.
   */
  extra?: Record<string, unknown>;
  /** Permite participar en una transacción mayor (p. ej. borrar una etapa). */
  executor?: DbOrTx;
  /** Si la etapa cambió desde que se autorizó, se responde 409 sin escribir. */
  expectedStageId?: string;
  /** El caller mayor publicará los efectos después de confirmar su transacción. */
  deferSideEffects?: boolean;
};

export type MoveSuccess = Extract<MoveResult, { ok: true }>;

async function executeMove(
  input: MoveInput,
  tx: DbOrTx,
  occurredAt: Date
): Promise<MoveResult> {
  // Bloquear el lead en una sentencia sin JOIN evita un 404 falso cuando otra
  // transacción cambia stage_id mientras ésta espera el candado. La lectura
  // enlazada se hace después, con la etapa ya confirmada.
  const [locked] = await tx
    .select({ id: schema.lead.id, archivedAt: schema.lead.archivedAt })
    .from(schema.lead)
    .where(scoped(schema.lead.organizationId, input.organizationId, eq(schema.lead.id, input.leadId)))
    .limit(1)
    .for("update");
  if (!locked || (locked.archivedAt && !input.allowArchived)) {
    return { ok: false, reason: "lead_not_found" };
  }

  const leadRows = await tx
    .select({ lead: schema.lead, stage: schema.pipelineStage })
    .from(schema.lead)
    .innerJoin(
      schema.pipelineStage,
      and(
        eq(schema.lead.stageId, schema.pipelineStage.id),
        eq(schema.pipelineStage.organizationId, input.organizationId)
      )
    )
    .where(
      scoped(
        schema.lead.organizationId,
        input.organizationId,
        eq(schema.lead.id, input.leadId)
      )
    )
    .limit(1);

  const current = leadRows[0];
  if (!current || (current.lead.archivedAt && !input.allowArchived)) {
    return { ok: false, reason: "lead_not_found" };
  }
  if (
    input.expectedStageId !== undefined &&
    current.lead.stageId !== input.expectedStageId
  ) {
    return { ok: false, reason: "stage_conflict" };
  }

  const targetRows = await tx
    .select()
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        input.organizationId,
        eq(schema.pipelineStage.id, input.toStageId)
      )
    )
    .limit(1);

  const target = targetRows[0];
  if (!target || target.pipelineKey !== current.stage.pipelineKey) {
    return { ok: false, reason: "stage_not_found" };
  }

  const changed = current.lead.stageId !== target.id;
  if (changed && target.kind === "lost" && !input.lossReason) {
    return { ok: false, reason: "loss_reason_required" };
  }

  await tx
    .update(schema.lead)
    .set({
      ...(input.extra ?? {}),
      stageId: target.id,
      ...(input.position !== undefined ? { position: input.position } : {}),
      updatedAt: new Date(),
    })
    .where(
      scoped(
        schema.lead.organizationId,
        input.organizationId,
        eq(schema.lead.id, input.leadId)
      )
    );

  const [leadRow] = await tx
    .select()
    .from(schema.lead)
    .where(
      scoped(
        schema.lead.organizationId,
        input.organizationId,
        eq(schema.lead.id, input.leadId)
      )
    )
    .limit(1);
  if (!leadRow) return { ok: false, reason: "lead_not_found" };

  if (changed) {
    await tx.insert(schema.leadStageEvent).values({
      id: newId("leadStageEvent"),
      organizationId: input.organizationId,
      leadId: leadRow.id,
      contactId: leadRow.contactId,
      fromStageId: current.stage.id,
      fromStageName: current.stage.name,
      toStageId: target.id,
      toStageName: target.name,
      toStageKind: target.kind,
      occurredAt,
      actorUserId: input.actorUserId ?? null,
      source: input.source,
      approximate: false,
      lossReason: target.kind === "lost" ? input.lossReason ?? null : null,
      lossNote: target.kind === "lost" ? input.lossNote ?? null : null,
    });
  }

  // La marca de cliente es histórica y sticky. Archivar o mover después la
  // oportunidad no quita al contacto de la cartera.
  if (target.kind === "won" && leadRow.contactId && !leadRow.archivedAt) {
    await tx
      .update(schema.contact)
      .set({ customerSince: occurredAt, updatedAt: new Date() })
      .where(
        scoped(
          schema.contact.organizationId,
          input.organizationId,
          and(
            eq(schema.contact.id, leadRow.contactId),
            isNull(schema.contact.customerSince)
          )
        )
      );
  }

  return {
    ok: true,
    lead: leadRow,
    changed,
    fromStageId: current.stage.id,
    fromStageName: current.stage.name,
    toStageId: target.id,
    toStageName: target.name,
    toStageKind: target.kind as StageKind,
    movedArchivedLead: Boolean(leadRow.archivedAt),
  };
}

/** Efectos de red/automatización: siempre fuera de la transacción que movió. */
export async function dispatchLeadMovedEffects(
  input: MoveInput,
  result: MoveSuccess
): Promise<void> {
  if (!result.changed || result.movedArchivedLead) return;

  publishWebhook(input.organizationId, "lead.stage_changed", {
    leadId: result.lead.id,
    contactId: result.lead.contactId,
    fromStageId: result.fromStageId,
    fromStageName: result.fromStageName,
    toStageId: result.toStageId,
    toStageName: result.toStageName,
    source: input.source,
  });

  try {
    const { onStageChanged } = await import("@/server/automation-events");
    await onStageChanged({
      organizationId: input.organizationId,
      contactId: result.lead.contactId,
      toStageId: result.lead.stageId,
      toStageKind: result.toStageKind,
    });
  } catch (err) {
    console.error("[automations] No se pudo evaluar el cambio de etapa:", err);
  }
}

export async function moveLeadToStage(input: MoveInput): Promise<MoveResult> {
  const db = getDb();
  const occurredAt = input.occurredAt ?? new Date();
  const result = input.executor
    ? await executeMove(input, input.executor, occurredAt)
    : await db.transaction((tx) => executeMove(input, tx, occurredAt));

  if (result.ok && !input.deferSideEffects) {
    await dispatchLeadMovedEffects(input, result);
  }
  return result;
}

/**
 * Evento de nacimiento del lead. Sin él, el embudo no tendría de dónde arrancar
 * y "prospectos que entraron" no podría contarse desde la bitácora.
 *
 * Las rutas de creación pasan su transacción para que lead y evento nazcan o se
 * reviertan juntos. Un fallo aquí aborta esa operación en vez de dejar una
 * oportunidad sin su primer registro de historial.
 */
export async function recordLeadCreated(input: {
  organizationId: string;
  leadId: string;
  contactId: string;
  stageId: string;
  occurredAt?: Date;
  actorUserId?: string | null;
  source?: StageChangeSource;
  /** Permite registrar el nacimiento en la misma transacción que el lead. */
  executor?: DbOrTx;
}): Promise<void> {
  const db = input.executor ?? getDb();
  const stage = await db
    .select({
      id: schema.pipelineStage.id,
      name: schema.pipelineStage.name,
      kind: schema.pipelineStage.kind,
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

  const s = stage[0];
  if (!s) return;

  await db.insert(schema.leadStageEvent).values({
    id: newId("leadStageEvent"),
    organizationId: input.organizationId,
    leadId: input.leadId,
    contactId: input.contactId,
    fromStageId: null,
    fromStageName: null,
    toStageId: s.id,
    toStageName: s.name,
    toStageKind: s.kind as StageKind,
    occurredAt: input.occurredAt ?? new Date(),
    actorUserId: input.actorUserId ?? null,
    source: input.source ?? "sistema",
    approximate: false,
    // Un lead no puede nacer perdido: el CHECK de la base lo permitiría solo
    // con motivo, y aquí nunca hay uno que capturar.
    lossReason: null,
    lossNote: null,
  });
}

export class LeadRelocationError extends Error {
  constructor(public code: "stage_not_found" | "stage_conflict") {
    super(
      code === "stage_not_found"
        ? "La etapa destino no existe o pertenece a otro pipeline"
        : "Una tarjeta cambió de etapa durante la reubicación"
    );
  }
}

export type RelocationResult = { moved: number; movements: MoveSuccess[] };

/**
 * Reubicación masiva al eliminar una etapa. Todos los movimientos y sus eventos
 * se confirman juntos; si uno falla, no se mueve ninguno. El caller mayor puede
 * pasar su transacción para que el borrado de la etapa también sea atómico.
 */
export async function relocateLeadsFromStage(input: {
  organizationId: string;
  fromStageId: string;
  toStageId: string;
  actorUserId?: string | null;
  executor?: DbOrTx;
}): Promise<RelocationResult> {
  const db = getDb();
  const run = async (tx: DbOrTx): Promise<RelocationResult> => {
    const [from] = await tx
      .select()
      .from(schema.pipelineStage)
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          input.organizationId,
          eq(schema.pipelineStage.id, input.fromStageId)
        )
      )
      .limit(1)
      .for("update");
    const [target] = await tx
      .select()
      .from(schema.pipelineStage)
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          input.organizationId,
          eq(schema.pipelineStage.id, input.toStageId)
        )
      )
      .limit(1);
    if (
      !from ||
      !target ||
      from.id === target.id ||
      from.pipelineKey !== target.pipelineKey
    ) {
      throw new LeadRelocationError("stage_not_found");
    }

    const leads = await tx
      .select({ id: schema.lead.id })
      .from(schema.lead)
      .where(
        scoped(
          schema.lead.organizationId,
          input.organizationId,
          eq(schema.lead.stageId, input.fromStageId)
        )
      )
      .orderBy(asc(schema.lead.position));

    const movements: MoveSuccess[] = [];
    for (const lead of leads) {
      const moveInput: MoveInput = {
        organizationId: input.organizationId,
        leadId: lead.id,
        toStageId: input.toStageId,
        actorUserId: input.actorUserId ?? null,
        source: "sistema",
        allowArchived: true,
        expectedStageId: input.fromStageId,
        executor: tx,
        deferSideEffects: true,
        lossReason: "otro",
        lossNote: `Reubicado al eliminar la etapa "${from.name}"`,
      };
      const result = await moveLeadToStage(moveInput);
      if (!result.ok) {
        throw new LeadRelocationError(
          result.reason === "stage_conflict" ? "stage_conflict" : "stage_not_found"
        );
      }
      movements.push(result);
    }
    return { moved: movements.length, movements };
  };

  const result = input.executor
    ? await run(input.executor)
    : await db.transaction(run);

  // Si esta función abrió la transacción, ya está confirmada y puede publicar.
  // Con executor, el caller publica después de confirmar la transacción mayor.
  if (!input.executor) {
    for (const movement of result.movements) {
      await dispatchLeadMovedEffects(
        {
          organizationId: input.organizationId,
          leadId: movement.lead.id,
          toStageId: input.toStageId,
          actorUserId: input.actorUserId ?? null,
          source: "sistema",
        },
        movement
      );
    }
  }
  return result;
}

/** El último motivo de pérdida registrado de un lead, si lo hay. */
export async function lastLossReason(
  organizationId: string,
  leadId: string
): Promise<{ reason: LossReason; note: string | null; at: Date } | null> {
  const db = getDb();
  const rows = await db
    .select({
      lossReason: schema.leadStageEvent.lossReason,
      lossNote: schema.leadStageEvent.lossNote,
      occurredAt: schema.leadStageEvent.occurredAt,
    })
    .from(schema.leadStageEvent)
    .where(
      scoped(
        schema.leadStageEvent.organizationId,
        organizationId,
        and(
          eq(schema.leadStageEvent.leadId, leadId),
          eq(schema.leadStageEvent.toStageKind, "lost")
        )
      )
    )
    .orderBy(asc(schema.leadStageEvent.occurredAt))
    .limit(50);

  const last = rows.filter((r) => r.lossReason).at(-1);
  if (!last?.lossReason) return null;
  return {
    reason: last.lossReason as LossReason,
    note: last.lossNote,
    at: last.occurredAt,
  };
}

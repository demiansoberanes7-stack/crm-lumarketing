import { and, asc, eq, getTableColumns, isNull, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { LossReason, StageChangeSource, StageKind } from "@/lib/types";
import { reportStageChange } from "@/server/attribution/conversions";
import { publishWebhook } from "@/server/webhooks/dispatcher";
import { recordAuditEvent } from "@/server/audit/service";
import { ensurePipelineSchema } from "./pipeline-schema";
import {
  createBusinessEvent,
  ensureBusinessEventOutboxSchema,
  toOutboxValues,
} from "@/lib/events/business";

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

export type MoveResult =
  | { ok: true; lead: LeadRow; changed: boolean }
  | {
      ok: false;
      reason:
        | "lead_not_found"
        | "stage_not_found"
        | "loss_reason_required"
        | "custom_pipeline_conflict";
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
};

export async function moveLeadToStage(input: MoveInput): Promise<MoveResult> {
  await ensurePipelineSchema();
  const db = getDb();
  const occurredAt = input.occurredAt ?? new Date();

  // 016: se anota aquí dentro y se reporta a Meta DESPUÉS del commit. Una
  // llamada de red dentro de la transacción la mantendría abierta mientras
  // Meta piensa, y una conversión jamás vale una transacción larga.
  let toStageKind: StageKind | null = null;
  let movingArchivedLead = false;
  const stageAuditRef: {
    value: { fromStageName: string | null; toStageName: string; contactId: string } | null;
  } = { value: null };

  const result = await db.transaction(async (tx) => {
    const leadRows = await tx
      .select({ lead: schema.lead, stage: schema.pipelineStage })
      .from(schema.lead)
      .leftJoin(
        schema.pipelineStage,
        eq(schema.lead.stageId, schema.pipelineStage.id)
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
      return { ok: false as const, reason: "lead_not_found" as const };
    }
    movingArchivedLead = Boolean(current.lead.archivedAt);

    const targetRows = await tx
      .select({
        ...getTableColumns(schema.pipelineStage),
        pipelineIsSystem: schema.pipeline.isSystem,
      })
      .from(schema.pipelineStage)
      .leftJoin(
        schema.pipeline,
        and(
          eq(schema.pipeline.organizationId, input.organizationId),
          eq(schema.pipeline.key, schema.pipelineStage.pipeline)
        )
      )
      .where(
        scoped(
          schema.pipelineStage.organizationId,
          input.organizationId,
          eq(schema.pipelineStage.id, input.toStageId)
        )
      )
      .limit(1);

    const target = targetRows[0];
    if (!target) return { ok: false as const, reason: "stage_not_found" as const };

    const changed = current.lead.stageId !== target.id;
    toStageKind = target.kind as StageKind;

    // El motivo se exige al ENTRAR a la etapa perdida. Reordenar una tarjeta
    // que ya estaba ahí no vuelve a preguntar.
    if (changed && target.kind === "lost" && !input.lossReason) {
      return { ok: false as const, reason: "loss_reason_required" as const };
    }

    if (changed && target.pipelineIsSystem === false) {
      const otherCustomLead = await tx
        .select({ id: schema.lead.id })
        .from(schema.lead)
        .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
        .innerJoin(
          schema.pipeline,
          and(
            eq(schema.pipeline.organizationId, input.organizationId),
            eq(schema.pipeline.key, schema.pipelineStage.pipeline)
          )
        )
        .where(
          and(
            eq(schema.lead.organizationId, input.organizationId),
            eq(schema.lead.contactId, current.lead.contactId),
            ne(schema.lead.id, input.leadId),
            isNull(schema.lead.archivedAt),
            eq(schema.pipeline.isSystem, false)
          )
        )
        .limit(1);
      if (otherCustomLead[0]) {
        return { ok: false as const, reason: "custom_pipeline_conflict" as const };
      }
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
    if (!leadRow) return { ok: false as const, reason: "lead_not_found" as const };

    if (changed) {
      stageAuditRef.value = {
        fromStageName: current.stage?.name ?? null,
        toStageName: target.name,
        contactId: leadRow.contactId,
      };
      await tx.insert(schema.leadStageEvent).values({
        id: newId("leadStageEvent"),
        organizationId: input.organizationId,
        leadId: leadRow.id,
        contactId: leadRow.contactId,
        fromStageId: current.stage?.id ?? null,
        fromStageName: current.stage?.name ?? null,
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
    if (target.kind === "won" && leadRow.contactId && !movingArchivedLead) {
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
      ok: true as const,
      lead: leadRow,
      changed,
      fromStageId: current.stage?.id ?? null,
      fromStageName: current.stage?.name ?? null,
      toStageId: target.id,
      toStageName: target.name,
    };
  });

  const stageAudit = stageAuditRef.value;
  // Actualiza resultados de predicciones solo después del commit comercial.
  // La observabilidad del modelo nunca debe revertir el cambio de etapa.
  if (result.ok && result.changed && (toStageKind === "won" || toStageKind === "lost")) {
    try {
      await getDb().update(schema.analyticsPredictionLog).set({
        outcome: toStageKind === "won",
        outcomeCents: toStageKind === "won" ? result.lead.amountCents ?? null : null,
        recordedAt: occurredAt,
      }).where(scoped(
        schema.analyticsPredictionLog.organizationId,
        input.organizationId,
        and(
          eq(schema.analyticsPredictionLog.entityType, "lead"),
          eq(schema.analyticsPredictionLog.entityId, result.lead.id),
          isNull(schema.analyticsPredictionLog.outcome)
        )
      ));
    } catch {
      console.warn("[analytics] no se pudo registrar el resultado de la predicción");
    }
  }

  if (result.ok && result.changed && stageAudit) {
    await recordAuditEvent({
      organizationId: input.organizationId,
      actor: {
        type: input.actorUserId ? "user" : "system",
        userId: input.actorUserId ?? null,
        label: input.actorUserId ? null : input.source,
      },
      action: "lead.stage_changed",
      resourceType: "lead",
      resourceId: result.lead.id,
      metadata: {
        contactId: stageAudit.contactId,
        fromStageName: stageAudit.fromStageName,
        toStageName: stageAudit.toStageName,
        toStageKind,
        source: input.source,
        archived: movingArchivedLead,
      },
    });
  }

  // 016 — Atribución: si esta instancia la tiene encendida, entrar a la etapa
  // que el negocio marcó como "lead calificado" o a una etapa ganada se le
  // reporta a Meta. Best-effort y ya fuera de la transacción: un fallo aquí
  // jamás puede costar el movimiento del lead, que ya está en firme.
  if (result.ok && result.changed && toStageKind !== null && !movingArchivedLead) {
    await reportStageChange({
      organizationId: input.organizationId,
      leadId: result.lead.id,
      contactId: result.lead.contactId,
      toStageId: result.lead.stageId,
      toStageKind,
    });
  }

  // Webhooks de salida: el sistema externo del dueño se entera del movimiento
  // por aquí. Best-effort y ya fuera de la transacción, igual que arriba.
  if (result.ok && result.changed && !movingArchivedLead) {
    publishWebhook(input.organizationId, "lead.stage_changed", {
      leadId: result.lead.id,
      contactId: result.lead.contactId,
      fromStageId: result.fromStageId,
      fromStageName: result.fromStageName,
      toStageId: result.toStageId,
      toStageName: result.toStageName,
      source: input.source,
    });

    // Reglas de automatización con trigger "cambió de etapa". Best-effort y con
    // import dinámico: `automation-events` entra al mismo grafo por este lado y
    // un ciclo estático dejaría módulos sin definir en el arranque. Un fallo
    // aquí jamás debe deshacer el movimiento, que ya está en firme.
    if (toStageKind !== null) {
      try {
        const { onStageChanged } = await import("@/server/automation-events");
        await onStageChanged({
          organizationId: input.organizationId,
          contactId: result.lead.contactId,
          toStageId: result.lead.stageId,
          toStageKind,
        });
      } catch (err) {
        console.error("[automations] No se pudo evaluar el cambio de etapa:", err);
      }
    }

    // Flujos visuales con disparador "Mover etapa": se evalúan por el ID de la
    // etapa de destino, así sobreviven a renombrar etapas o crear nuevas.
    try {
      const [conversation] = await getDb()
        .select({ id: schema.conversation.id })
        .from(schema.conversation)
        .where(
          scoped(
            schema.conversation.organizationId,
            input.organizationId,
            eq(schema.conversation.contactId, result.lead.contactId),
            eq(schema.conversation.isTest, false)
          )
        )
        .limit(1);
      if (result.lead.contactId && result.lead.stageId) {
        // Prompt 38: disparo preparado contra el catálogo versionado. El motor
        // solo ejecuta la versión publicada activa del tenant; se conserva el
        // mismo handler y el mismo contenido que en el camino legacy.
        const [{ runFlowsForStageChange }, { createBusinessEvent }, { prepareAutomationTrigger }] =
          await Promise.all([
            import("@/server/automation-flows/service"),
            import("@/lib/events/business"),
            import("@/server/automation-triggers"),
          ]);
        const event = createBusinessEvent({
          type: "lead.stage.changed",
          organizationId: input.organizationId,
          source: "user",
          payload: {
            leadId: result.lead.id,
            contactId: result.lead.contactId,
            fromStageId: result.fromStageId ?? null,
            toStageId: result.lead.stageId,
            source: "dueno",
            actorUserId: input.actorUserId ?? null,
            lossReason: input.lossReason ?? null,
          },
        });
        const dispatch = prepareAutomationTrigger(event, input.organizationId);
        if (dispatch && !dispatch.duplicate && dispatch.registration.status === "executable") {
          await runFlowsForStageChange({
            organizationId: input.organizationId,
            conversationId: conversation?.id ?? null,
            contactId: result.lead.contactId,
            actorUserId: input.actorUserId ?? undefined,
            toStageId: result.lead.stageId,
            toStageName: result.toStageName,
          });
        }
      }
    } catch (err) {
      console.error("[automation-flows] No se pudo evaluar el cambio de etapa:", err);
    }
  }

  return result;
}

/**
 * Evento de nacimiento del lead. Sin él, el embudo no tendría de dónde arrancar
 * y "prospectos que entraron" no podría contarse desde la bitácora.
 *
 * Best-effort a propósito: quien lo llama viene de crear un lead (a veces desde
 * la ingesta de un mensaje de WhatsApp), y un fallo aquí jamás debe tumbar esa
 * ruta. El lead sin evento aparecería con su fecha de creación de todos modos.
 */
export async function recordLeadCreated(input: {
  organizationId: string;
  leadId: string;
  contactId: string;
  stageId: string;
  occurredAt?: Date;
  actorUserId?: string | null;
  source?: StageChangeSource;
}): Promise<void> {
  await ensurePipelineSchema();
  const db = getDb();
  const stage = await db
    .select({
      id: schema.pipelineStage.id,
      name: schema.pipelineStage.name,
      kind: schema.pipelineStage.kind,
      pipeline: schema.pipelineStage.pipeline,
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

  const occurredAt = input.occurredAt ?? new Date();
  // El nacimiento del lead entra al catálogo versionado en la MISMA transacción
  // que su bitácora. El worker del outbox lo publica al bus y el registro de
  // disparadores ejecuta el trigger visual `new_lead`.
  const event = createBusinessEvent({
    type: "lead.created",
    organizationId: input.organizationId,
    source: "system",
    occurredAt: occurredAt.toISOString(),
    payload: {
      leadId: input.leadId,
      contactId: input.contactId,
      stageId: s.id,
      pipeline: s.pipeline === "clientes" ? "clientes" : "prospectos",
      source: input.source ?? "sistema",
      actorUserId: input.actorUserId ?? null,
    },
  });
  await ensureBusinessEventOutboxSchema();
  await db.transaction(async (tx) => {
    await tx.insert(schema.leadStageEvent).values({
      id: newId("leadStageEvent"),
      organizationId: input.organizationId,
      leadId: input.leadId,
      contactId: input.contactId,
      fromStageId: null,
      fromStageName: null,
      toStageId: s.id,
      toStageName: s.name,
      toStageKind: s.kind as StageKind,
      occurredAt,
      actorUserId: input.actorUserId ?? null,
      source: input.source ?? "sistema",
      approximate: false,
      // Un lead no puede nacer perdido: el CHECK de la base lo permitiría solo
      // con motivo, y aquí nunca hay uno que capturar.
      lossReason: null,
      lossNote: null,
    });
    await tx.insert(schema.businessEventOutbox).values(
      toOutboxValues(event, { type: "lead", id: input.leadId })
    );
  });
}

/**
 * Reubicación masiva al eliminar una etapa. Un evento por lead: el embudo debe
 * poder explicar por qué 30 tarjetas cambiaron de columna el mismo minuto.
 */
export async function relocateLeadsFromStage(input: {
  organizationId: string;
  fromStageId: string;
  toStageId: string;
  actorUserId?: string | null;
}): Promise<number> {
  await ensurePipelineSchema();
  const db = getDb();
  const leads = await db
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

  const stageRows = await db
    .select({ name: schema.pipelineStage.name })
    .from(schema.pipelineStage)
    .where(
      scoped(
        schema.pipelineStage.organizationId,
        input.organizationId,
        eq(schema.pipelineStage.id, input.fromStageId)
      )
    )
    .limit(1);
  const fromName = stageRows[0]?.name ?? "una etapa eliminada";

  let moved = 0;
  for (const l of leads) {
    const res = await moveLeadToStage({
      organizationId: input.organizationId,
      leadId: l.id,
      toStageId: input.toStageId,
      actorUserId: input.actorUserId ?? null,
      source: "sistema",
      allowArchived: true,
      // Si el destino resulta ser la etapa perdida, el motivo no se puede
      // inventar pero tampoco puede faltar: se registra lo que de verdad pasó.
      lossReason: "otro",
      lossNote: `Reubicado al eliminar la etapa "${fromName}"`,
    });
    if (res.ok) moved += 1;
  }
  return moved;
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

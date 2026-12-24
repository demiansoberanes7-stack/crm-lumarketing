import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { descNullsLast } from "@/lib/db/order";
import { scoped } from "@/lib/db/tenant";
import { markAsCustomer } from "@/server/leads/customer";
import { recordLeadCreated } from "@/server/leads/stage-history";
import { recordLeadFirstTouch } from "@/server/attribution/touch";
import { publishWebhook } from "@/server/webhooks/dispatcher";
import type { StageChangeSource } from "@/lib/types";
import { ensurePipelineSchema } from "@/server/leads/pipeline-schema";

/**
 * Lead con más derechos sobre el contacto: el principal y, de igual, el más
 * activo. Es función y no constante de módulo a propósito: los tests de unit
 * mockean `@/lib/db` con un `schema` parcial, y evaluar `schema.lead` al
 * importar revienta módulos que ni siquiera hablan de leads.
 */
function leadPreferenceOrder() {
  return [
    desc(schema.lead.isPrimary),
    // Sin `nulls last`, un lead sin actividad le ganaba al activo: Postgres
    // pone los NULL primero en un DESC.
    descNullsLast(schema.lead.lastActivityAt),
    desc(schema.lead.createdAt),
  ];
}

/** Conexión o transacción. Mismo atajo que usa el resto del ciclo comercial. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DbOrTx = any;

/**
 * Deja la última actividad en el máximo entre lo que traía el lead y la nueva
 * (dos webhooks simultáneos no pueden atrasarla).
 *
 * Nota para el guardarraíl de `stage-history`: es el único `.update(schema.lead)`
 * de este archivo y no toca `stageId` — solo refresca actividad. Se mantiene
 * en una función aparte al final para que el análisis de bloques de esa
 * prueba no alcance escrituras de etapa de otros flujos.
 */
async function refreshLeadActivity(db: DbOrTx, leadId: string, at: Date): Promise<void> {
  const activityAt = sql.param(at, schema.lead.lastActivityAt);
  await db
    .update(schema.lead)
    .set({
      lastActivityAt: sql`GREATEST(COALESCE(${schema.lead.lastActivityAt}, ${activityAt}), ${activityAt})`,
      updatedAt: new Date(),
    })
    .where(eq(schema.lead.id, leadId));
}

/**
 * La actividad de bandeja solo actualiza oportunidades que el equipo ya abrió.
 * Un mensaje nuevo crea/actualiza la ficha del contacto, pero no lo mete al
 * Pipeline: agregar una oportunidad es una decisión explícita del equipo.
 */
export async function onLeadActivity(
  organizationId: string,
  contactId: string,
  at: Date
): Promise<void> {
  const db = getDb();

  const existing = await db
    .select({ id: schema.lead.id })
    .from(schema.lead)
    .where(
      scoped(
        schema.lead.organizationId,
        organizationId,
        and(eq(schema.lead.contactId, contactId), isNull(schema.lead.archivedAt))
      )
    )
    .orderBy(...leadPreferenceOrder())
    .limit(1);

  if (existing[0]) {
    await refreshLeadActivity(db, existing[0].id, at);
  }
}

/**
 * Crea una oportunidad de forma explícita. Se usa desde altas manuales,
 * importaciones y acciones del Pipeline. Los mensajes de la bandeja no llaman
 * esta función: un contacto nuevo no entra al Pipeline por recibir un mensaje.
 * Vive en un solo sitio a propósito: el cálculo de la posición, la carrera
 * entre dos webhooks y el registro en la bitácora son lo bastante sutiles como
 * para que dos copias diverjan en el primer cambio.
 *
 * **Multi-oportunidad** (se levantó `lead_contact_uq`): un contacto puede tener
 * varias oportunidades. Una solicitud sin etapa reutiliza la oportunidad que
 * sigue ABIERTA; si todas se cerraron, la siguiente alta explícita abre otra.
 * La captura manual nunca reutiliza: el dueño pidió otra oportunidad a
 * propósito. Quien nace primero queda como `isPrimary` (las rutas 1:1 operan
 * sobre él).
 *
 * Devuelve `null` si el pipeline no tiene etapas abiertas; la captura manual
  * muestra ese caso como error y la importación puede tratarlo como no creado.
 */
export async function createLeadForContact(input: {
  organizationId: string;
  contactId: string;
  stageId?: string;
  /** Solo se informa al crear desde un pipeline personalizado. */
  pipelineKey?: string;
  at?: Date;
  /** Quién dio de alta: el sistema de importación o la captura manual. */
  source?: StageChangeSource;
  actorUserId?: string | null;
  /** Rechaza oportunidades duplicadas activas en el mismo pipeline bajo el lock del contacto. */
  preventDuplicate?: boolean;
}): Promise<
  | { id: string; stageId: string; reused?: boolean }
  | { blocked: true; reason: "custom_pipeline_conflict" | "duplicate_active" }
  | null
> {
  await ensurePipelineSchema();
  const db = getDb();

  // Toda la decisión (¿hay oportunidad abierta? ¿quién es la principal? ¿cuál
  // es la posición?) corre dentro de la transacción y tras el advisory lock:
  // el índice único que antes impedía duplicados ya no existe, y sin este
  // candado dos altas simultáneas abrirían la misma oportunidad.
  const creado = await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`${input.organizationId}:${input.contactId}`}))`
    );

    let stageId = input.stageId;
    if (!stageId) {
      const firstStage = await tx
        .select({ id: schema.pipelineStage.id })
        .from(schema.pipelineStage)
        .where(
          and(
            eq(schema.pipelineStage.organizationId, input.organizationId),
            eq(schema.pipelineStage.pipeline, "prospectos"),
            eq(schema.pipelineStage.kind, "open")
          )
        )
        .orderBy(asc(schema.pipelineStage.position))
        .limit(1);
      if (!firstStage[0]) return null;
      stageId = firstStage[0].id;

      const [open] = await tx
        .select({ id: schema.lead.id, leadStageId: schema.lead.stageId })
        .from(schema.lead)
        .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
        .where(
          and(
            eq(schema.lead.contactId, input.contactId),
            eq(schema.pipelineStage.pipeline, "prospectos"),
            eq(schema.pipelineStage.kind, "open"),
            eq(schema.lead.organizationId, input.organizationId),
            isNull(schema.lead.archivedAt)
          )
        )
        .orderBy(...leadPreferenceOrder())
        .limit(1);
      if (open) {
        const reuse = { id: open.id, stageId: open.leadStageId, reused: true };
        await refreshLeadActivity(tx, open.id, input.at ?? new Date());
        return reuse;
      }
    }

    if (input.preventDuplicate && stageId) {
      const [targetStage] = await tx.select({ pipeline: schema.pipelineStage.pipeline })
        .from(schema.pipelineStage)
        .where(and(
          eq(schema.pipelineStage.organizationId, input.organizationId),
          eq(schema.pipelineStage.id, stageId)
        )).limit(1);
      if (targetStage) {
        const [samePipeline] = await tx.select({ id: schema.lead.id })
          .from(schema.lead)
          .innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId))
          .where(and(
            eq(schema.lead.organizationId, input.organizationId),
            eq(schema.lead.contactId, input.contactId),
            isNull(schema.lead.archivedAt),
            eq(schema.pipelineStage.organizationId, input.organizationId),
            eq(schema.pipelineStage.pipeline, targetStage.pipeline)
          )).limit(1);
        if (samePipeline) return { blocked: true as const, reason: "duplicate_active" as const };
      }
    }

    // Prospectos y Clientes son carteras compartidas: un contacto puede estar
    // en ambas. Los pipelines personalizados son oportunidades exclusivas para
    // evitar que el mismo contacto aparezca en dos tableros personalizados.
    if (input.pipelineKey) {
      const custom = await tx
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
            eq(schema.lead.contactId, input.contactId),
            isNull(schema.lead.archivedAt),
            eq(schema.pipeline.isSystem, false)
          )
        )
        .limit(1);
      if (custom[0]) return { blocked: true as const, reason: "custom_pipeline_conflict" as const };
    }

    const maxPos = await tx
      .select({ max: sql<number>`coalesce(max(${schema.lead.position}), -1)` })
      .from(schema.lead)
      .where(
        and(
          eq(schema.lead.organizationId, input.organizationId),
          eq(schema.lead.stageId, stageId)
        )
      );

    const [previo] = await tx
      .select({ id: schema.lead.id })
      .from(schema.lead)
      .where(
        scoped(
          schema.lead.organizationId,
          input.organizationId,
          and(eq(schema.lead.contactId, input.contactId), isNull(schema.lead.archivedAt))
        )
      )
      .limit(1);

    const inserted = await tx
      .insert(schema.lead)
      .values({
        id: newId("lead"),
        organizationId: input.organizationId,
        contactId: input.contactId,
        stageId,
        position: (maxPos[0]?.max ?? -1) + 1,
        lastActivityAt: input.at ?? null,
        isPrimary: !previo,
      })
      .returning({ id: schema.lead.id, stageId: schema.lead.stageId });

    const fila = inserted[0];
    const [stage] = await tx
      .select({ pipeline: schema.pipelineStage.pipeline })
      .from(schema.pipelineStage)
      .where(scoped(schema.pipelineStage.organizationId, input.organizationId, eq(schema.pipelineStage.id, stageId)))
      .limit(1);
    if (fila && stage?.pipeline === "clientes") {
      await markAsCustomer(tx, {
        organizationId: input.organizationId,
        contactId: input.contactId,
        at: input.at ?? new Date(),
      });
    }
    return fila ? { id: fila.id, stageId: fila.stageId, reused: false } : null;
  });

  if (!creado) return null;
  if ("blocked" in creado) return creado;
  // Ya existía una oportunidad abierta: no nació nada, así que no hay
  // bitácora, ni webhook, ni automatización que disparar.
  if (creado.reused) return creado;

  // El nacimiento de la oportunidad es el primer evento del embudo: sin él,
  // "prospectos que entraron en el periodo" no se podría contar desde la
  // bitácora. Va aquí DENTRO y no en quien llama, porque los caminos que crean
  // leads son varios y el segundo que alguien agregue lo olvidaría.
  await recordLeadCreated({
    organizationId: input.organizationId,
    leadId: creado.id,
    contactId: input.contactId,
    stageId: creado.stageId,
    occurredAt: input.at,
    actorUserId: input.actorUserId ?? null,
    source: input.source ?? "sistema",
  });

  publishWebhook(input.organizationId, "lead.created", {
    lead: { id: creado.id, stageId: creado.stageId },
    contactId: input.contactId,
  });

  // Primer toque de atribución del contacto (first touch). Best-effort: la
  // atribución nunca puede tumbar el alta de la oportunidad.
  await recordLeadFirstTouch({
    organizationId: input.organizationId,
    contactId: input.contactId,
    occurredAt: input.at ?? undefined,
  });

  // Reglas de automatización con trigger "entró al pipeline" (la bienvenida).
  // Best-effort y con import dinámico por el mismo motivo que los webhooks:
  // jamás puede tumbar el alta del lead ni enredar el grafo de imports.
  try {
    const { onLeadCreated } = await import("@/server/automation-events");
    await onLeadCreated({ organizationId: input.organizationId, contactId: input.contactId });
  } catch (err) {
    console.error("[automations] No se pudo evaluar el alta del lead:", err);
  }

  return creado;
}

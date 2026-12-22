import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { descNullsLast } from "@/lib/db/order";
import { scoped } from "@/lib/db/tenant";
import { recordLeadCreated } from "@/server/leads/stage-history";
import { publishWebhook } from "@/server/webhooks/dispatcher";
import type { StageChangeSource } from "@/lib/types";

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

export class LeadCreationError extends Error {
  constructor(
    public code:
      | "invalid_contact"
      | "invalid_stage"
      | "invalid_property"
      | "member_not_found"
      | "no_stage",
    message: string
  ) {
    super(message);
  }
}

export type CreateLeadForContactInput = {
  organizationId: string;
  contactId: string;
  stageId?: string;
  /** Embudo usado para elegir la primera etapa cuando no se envía stageId. */
  pipelineKey?: string;
  propertyId?: string | null;
  /** Si viene, lead y primer evento de asignación se confirman juntos. */
  assignedUserId?: string | null;
  assignedByUserId?: string | null;
  /** Importe inicial en centavos; se persiste en el mismo INSERT del lead. */
  amountCents?: number | null;
  currency?: "MXN" | "USD" | null;
  at?: Date;
  /** Quién dio de alta: el webhook es `sistema`, la captura manual `dueno`. */
  source?: StageChangeSource;
  actorUserId?: string | null;
  /** Permite integrar el lead en una transacción mayor del contacto. */
  executor?: DbOrTx;
  /** El llamador ejecutará bitácora/webhooks después de confirmar su transacción. */
  deferSideEffects?: boolean;
};

export type CreatedLead = { id: string; stageId: string; reused?: boolean };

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
 * Actividad de lead al recibir un mensaje (US2): si el contacto no tiene lead,
 * se crea en la primera etapa del pipeline; si lo tiene, se actualiza su
 * última actividad.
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
        and(
          eq(schema.lead.contactId, contactId),
          isNull(schema.lead.archivedAt),
          inArray(schema.pipelineStage.kind, ["open", "qualified"])
        )
      )
    )
    .orderBy(...leadPreferenceOrder())
    .limit(1);

  if (existing[0]) {
    await refreshLeadActivity(db, existing[0].id, at);
    return;
  }

  await createLeadForContact({ organizationId, contactId, at });
}

/**
 * Crea la oportunidad de un contacto. Lo comparten el webhook (sin `stageId`:
 * primera etapa abierta) y la captura manual (con la etapa que elija el dueño).
 * Vive en un solo sitio a propósito: el cálculo de la posición, la carrera
 * entre dos webhooks y el registro en la bitácora son lo bastante sutiles como
 * para que dos copias diverjan en el primer cambio.
 *
 * **Multi-oportunidad** (se levantó `lead_contact_uq`): un contacto puede tener
 * varias oportunidades. La que reutiliza el webhook es la que sigue ABIERTA;
 * si todas se cerraron, un mensaje nuevo abre otra. La captura manual nunca
 * reutiliza: el dueño pidió otra oportunidad a propósito. Quien nace primero
 * queda como `isPrimary` (las rutas 1:1 operan sobre él).
 *
 * Devuelve `null` si el pipeline no tiene etapas abiertas — quien llama decide
 * si eso es un error que mostrar (captura manual) o un silencio aceptable
 * (webhook: jamás debe tumbar la ingesta de un mensaje).
 */
export async function createLeadForContact(
  input: CreateLeadForContactInput
): Promise<CreatedLead | null> {
  const db = getDb();

  const run = async (tx: DbOrTx): Promise<CreatedLead | null> => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`${input.organizationId}:${input.contactId}`}))`
    );

    // El id de contacto también viene de clientes externos (MCP/CSV): se valida
    // dentro de la transacción para impedir oportunidades cross-tenant.
    const [contact] = await tx
      .select({ id: schema.contact.id })
      .from(schema.contact)
      .where(
        scoped(
          schema.contact.organizationId,
          input.organizationId,
          eq(schema.contact.id, input.contactId)
        )
      )
      .limit(1);
    if (!contact) {
      throw new LeadCreationError(
        "invalid_contact",
        "El contacto no existe en esta organización"
      );
    }

    let stageId = input.stageId;
    if (stageId) {
      const [stage] = await tx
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
            eq(schema.pipelineStage.id, stageId)
          )
        )
        .limit(1);
      if (
        !stage ||
        (stage.kind !== "open" && stage.kind !== "qualified") ||
        (input.pipelineKey && stage.pipelineKey !== input.pipelineKey)
      ) {
        throw new LeadCreationError(
          "invalid_stage",
          "La etapa no existe en este pipeline o no admite prospectos nuevos"
        );
      }
    } else {
      const firstStage = await tx
        .select({ id: schema.pipelineStage.id })
        .from(schema.pipelineStage)
        .where(
          and(
            eq(schema.pipelineStage.organizationId, input.organizationId),
            eq(schema.pipelineStage.kind, "open"),
            input.pipelineKey
              ? eq(schema.pipelineStage.pipelineKey, input.pipelineKey)
              : undefined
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
            inArray(schema.pipelineStage.kind, ["open", "qualified"]),
            input.pipelineKey
              ? eq(schema.pipelineStage.pipelineKey, input.pipelineKey)
              : undefined,
            eq(schema.lead.organizationId, input.organizationId),
            isNull(schema.lead.archivedAt)
          )
        )
        .orderBy(...leadPreferenceOrder())
        .limit(1);
      // Una captura manual con asignación siempre abre una oportunidad nueva:
      // reutilizar otra le cambiaría el dueño sin una autorización explícita.
      if (open && !input.assignedUserId) {
        const reuse = { id: open.id, stageId: open.leadStageId, reused: true };
        await refreshLeadActivity(tx, open.id, input.at ?? new Date());
        return reuse;
      }
    }

    if (!stageId) {
      throw new LeadCreationError(
        "no_stage",
        "El tablero no tiene etapas abiertas donde colocar al prospecto"
      );
    }

    if (input.propertyId) {
      const [property] = await tx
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
        throw new LeadCreationError(
          "invalid_property",
          "La propiedad no existe en esta organización"
        );
      }
    }
    if (input.assignedUserId) {
      const [member] = await tx
        .select({ userId: schema.member.userId })
        .from(schema.member)
        .where(
          scoped(
            schema.member.organizationId,
            input.organizationId,
            eq(schema.member.userId, input.assignedUserId),
            isNull(schema.member.suspendedAt)
          )
        )
        .limit(1);
      if (!member) {
        throw new LeadCreationError(
          "member_not_found",
          "El asesor debe ser miembro de esta organización"
        );
      }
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
        propertyId: input.propertyId ?? null,
        amountCents: input.amountCents ?? null,
        currency:
          input.amountCents == null ? null : (input.currency ?? "MXN"),
        position: (maxPos[0]?.max ?? -1) + 1,
        lastActivityAt: input.at ?? null,
        isPrimary: !previo,
      })
      .returning({ id: schema.lead.id, stageId: schema.lead.stageId });

    const fila = inserted[0];
    if (fila && input.assignedUserId) {
      await tx.insert(schema.leadAsignacionEvento).values({
        id: newId("leadAsignacionEvento"),
        organizationId: input.organizationId,
        leadId: fila.id,
        assignedUserId: input.assignedUserId,
        assignedByUserId: input.assignedByUserId ?? input.actorUserId ?? null,
        createdAt: new Date(),
      });
    }
    if (fila) {
      // El primer evento del embudo también revierte si falla el alta. Así no
      // queda una oportunidad persistida sin su fecha de entrada auditable.
      await recordLeadCreated({
        organizationId: input.organizationId,
        leadId: fila.id,
        contactId: input.contactId,
        stageId: fila.stageId,
        occurredAt: input.at,
        actorUserId: input.actorUserId ?? null,
        source: input.source ?? "sistema",
        executor: tx,
      });
    }
    return fila ? { id: fila.id, stageId: fila.stageId, reused: false } : null;
  };

  // La decisión completa corre tras el advisory lock. Si el llamador ya abrió
  // una transacción (contacto + lead), reutilizamos esa conexión para no dejar
  // un contacto huérfano cuando falla la oportunidad.
  const creado = input.executor
    ? await run(input.executor)
    : await db.transaction(run);

  if (!creado) return null;
  if (creado.reused || input.deferSideEffects) return creado;
  await dispatchLeadCreatedEffects(input, creado);
  return creado;
}

/** Efectos externos de un lead recién nacido; siempre después del commit. */
export async function dispatchLeadCreatedEffects(
  input: CreateLeadForContactInput,
  creado: CreatedLead
): Promise<void> {
  if (creado.reused) return;

  // El nacimiento de la oportunidad ya quedó registrado en la transacción.
  // Aquí solo viajan los efectos externos, siempre después del commit.
  publishWebhook(input.organizationId, "lead.created", {
    lead: { id: creado.id, stageId: creado.stageId },
    contactId: input.contactId,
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
}

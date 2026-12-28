import { and, asc, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { graphRequest, MetaApiError } from "@/lib/meta/client";

/**
 * 026 — Avance de los prospectos de formulario, para que Meta optimice hacia
 * quien sí compra (Conversions API para CRM).
 *
 * El cambio de etapa solo anota en `meta_lead_event`; el envío ocurre en el
 * barrido, con reintento. Hacia Meta viaja su propio número de envío, el nombre
 * de la etapa y la fecha: ni nombre, ni teléfono, ni correo, ni montos.
 */

/** Nombres fijos: cambiar uno le crea a Meta una etapa distinta y reinicia su aprendizaje. */
export const FORM_LEAD_EVENTS = {
  nuevo: "Prospecto nuevo",
  calificado: "Prospecto calificado",
  cliente: "Cliente",
} as const;
export type FormLeadStage = keyof typeof FORM_LEAD_EVENTS;

/** Etapas que se dan por alcanzadas: quien ya es cliente también fue calificado. */
const REACHED: Record<FormLeadStage, FormLeadStage[]> = {
  nuevo: ["nuevo"],
  calificado: ["nuevo", "calificado"],
  cliente: ["nuevo", "calificado", "cliente"],
};

/** Meta descarta los eventos con más de 7 días. */
const MAX_AGE_MS = 7 * 86_400_000;
const BATCH = 200;

export async function queueFormLeadEvents(organizationId: string, contactId: string, stage: FormLeadStage): Promise<void> {
  try {
    const db = getDb();
    // Si llenó varios formularios, el avance es del más reciente.
    const [lead] = await db
      .select({ id: schema.metaFormLead.id })
      .from(schema.metaFormLead)
      .where(scoped(
        schema.metaFormLead.organizationId, organizationId,
        eq(schema.metaFormLead.contactId, contactId),
        eq(schema.metaFormLead.isTest, false)
      ))
      .orderBy(desc(schema.metaFormLead.submittedAt))
      .limit(1);
    if (!lead) return;
    const occurredAt = new Date();
    await db.insert(schema.metaLeadEvent)
      .values(REACHED[stage].map((reached) => ({
        id: newId("metaLeadEvent"),
        organizationId,
        formLeadId: lead.id,
        eventName: FORM_LEAD_EVENTS[reached],
        occurredAt,
      })))
      .onConflictDoNothing({ target: [schema.metaLeadEvent.formLeadId, schema.metaLeadEvent.eventName] });
  } catch (error) {
    // Mover una etapa o convertir a cliente nunca falla por esto.
    console.error("[meta-leads] no se pudo anotar el avance:", error);
  }
}

type StageRow = { id: string; kind: string; position: number };

/** Ganada = cliente. Calificada, o cualquiera después de ella, = calificado. */
export function formLeadStageFor(stages: StageRow[], toStageId: string): FormLeadStage | null {
  const target = stages.find((stage) => stage.id === toStageId);
  if (!target || target.kind === "lost") return null;
  if (target.kind === "won") return "cliente";
  const qualified = stages.filter((stage) => stage.kind === "qualified").map((stage) => stage.position);
  return qualified.length > 0 && target.position >= Math.min(...qualified) ? "calificado" : null;
}

export async function reportFormLeadStage(input: { organizationId: string; contactId: string; toStageId: string }): Promise<void> {
  try {
    const db = getDb();
    const [target] = await db
      .select({ pipeline: schema.pipelineStage.pipeline })
      .from(schema.pipelineStage)
      .where(scoped(schema.pipelineStage.organizationId, input.organizationId, eq(schema.pipelineStage.id, input.toStageId)))
      .limit(1);
    if (!target) return;
    const stages = await db
      .select({ id: schema.pipelineStage.id, kind: schema.pipelineStage.kind, position: schema.pipelineStage.position })
      .from(schema.pipelineStage)
      .where(scoped(schema.pipelineStage.organizationId, input.organizationId, eq(schema.pipelineStage.pipeline, target.pipeline)));
    const stage = formLeadStageFor(stages, input.toStageId);
    if (stage) await queueFormLeadEvents(input.organizationId, input.contactId, stage);
  } catch (error) {
    console.error("[meta-leads] no se pudo leer la etapa:", error);
  }
}

/** Forma exacta que pide Meta para un CRM. Exportada para fijarla en una prueba. */
export function buildFormLeadEvent(input: { eventName: string; occurredAt: Date; submittedAt: Date; metaLeadId: string }) {
  return {
    data: [{
      event_name: input.eventName,
      // Meta descarta un evento anterior al envío del formulario.
      event_time: Math.max(Math.floor(input.occurredAt.getTime() / 1000), Math.floor(input.submittedAt.getTime() / 1000) + 1),
      action_source: "system_generated",
      // Como texto: 17 dígitos no caben exactos en un número de JavaScript.
      user_data: { lead_id: input.metaLeadId },
      custom_data: { event_source: "crm", lead_event_source: "Zorro Tech CRM" },
    }],
  };
}

/**
 * Un rechazo de este evento en particular; lo demás (caída, permisos, límite) se
 * reintenta. El subcódigo 33 es «no veo ese conjunto de datos»: falla la conexión,
 * no el evento, y darlos por perdidos vaciaría la cola.
 */
export function isPermanent(error: unknown): boolean {
  if (!(error instanceof MetaApiError) || error.status !== 400 || error.code !== 100) return false;
  const details = error.details as { error?: { error_subcode?: number } } | null;
  return details?.error?.error_subcode !== 33;
}

/**
 * Envía lo pendiente, del más antiguo al más nuevo y de uno en uno: Meta tira el
 * lote completo si un solo evento trae error. Lanza si Meta no está disponible.
 */
export async function sendFormLeadEvents(organizationId: string, access: { token: string; datasetId: string }): Promise<void> {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.metaLeadEvent.id,
      eventName: schema.metaLeadEvent.eventName,
      occurredAt: schema.metaLeadEvent.occurredAt,
      submittedAt: schema.metaFormLead.submittedAt,
      metaLeadId: schema.metaFormLead.metaLeadId,
    })
    .from(schema.metaLeadEvent)
    .innerJoin(schema.metaFormLead, and(
      eq(schema.metaFormLead.id, schema.metaLeadEvent.formLeadId),
      eq(schema.metaFormLead.organizationId, organizationId)
    ))
    .where(scoped(schema.metaLeadEvent.organizationId, organizationId, eq(schema.metaLeadEvent.status, "pending")))
    .orderBy(asc(schema.metaLeadEvent.occurredAt))
    .limit(BATCH);

  const update = (id: string, values: Partial<typeof schema.metaLeadEvent.$inferInsert>) =>
    db.update(schema.metaLeadEvent).set(values)
      .where(scoped(schema.metaLeadEvent.organizationId, organizationId, eq(schema.metaLeadEvent.id, id)));

  for (const row of rows) {
    if (Date.now() - row.occurredAt.getTime() > MAX_AGE_MS) {
      await update(row.id, { status: "failed", error: "Pasaron más de 7 días: Meta ya no lo acepta." });
      continue;
    }
    try {
      const ack = await graphRequest<{ events_received?: number }>(`${access.datasetId}/events`, {
        method: "POST", token: access.token, body: buildFormLeadEvent(row),
      });
      // Meta puede responder 200 y descartar el evento.
      if (!ack?.events_received) {
        await update(row.id, { status: "failed", error: "Meta lo recibió, pero lo descartó." });
        continue;
      }
      await update(row.id, { status: "sent", sentAt: new Date(), error: null });
    } catch (error) {
      if (!isPermanent(error)) throw error;
      await update(row.id, { status: "failed", error: (error as Error).message.slice(0, 300) });
    }
  }
}

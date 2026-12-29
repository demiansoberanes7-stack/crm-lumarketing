import { and, asc, desc, eq, inArray, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { StageKind } from "@/lib/types";
import { sendBusinessMessagingEvent } from "@/lib/meta/capi";
import { MetaApiError } from "@/lib/meta/client";
import { isPermanent } from "@/server/meta-leads/permanent";
import { recordEvent } from "@/server/notifications/events";
import { getCredentialsByOrg } from "@/server/whatsapp/credentials";
import { atribucionEnabled } from "@/server/attribution/flag";
import { getCapiSettings } from "@/server/attribution/settings";
import { getAttributionForConversation } from "@/server/attribution/store";

/**
 * 016 — Reporte de conversiones a Meta.
 *
 * Tres reglas duras, y ninguna es opcional:
 *
 * 1. **Dedup en la base**, no en el código: la fila se inserta ANTES de hablar
 *    con Meta, con `ON CONFLICT DO NOTHING` sobre (org, conversación, evento).
 *    A Meta no se le puede des-enviar una compra.
 * 2. **Best-effort absoluto**: nada de lo que pase aquí —Meta caído, token
 *    vencido, dataset sin configurar— puede impedir que el lead se mueva de
 *    etapa. Se registra el desenlace y se sigue.
 * 3. **Todo intento deja rastro**: `sent`, `failed` o `skipped` con el motivo
 *    escrito. Las filas `skipped` son la respuesta a "¿por qué este lead no
 *    aparece en Meta?", que sin ellas se contesta adivinando.
 */

/** Los dos eventos que Zorro Tech emite (nombres del catálogo de Meta, tal cual). */
export const QUALIFIED_EVENT = "QualifiedLead";
export const PURCHASE_EVENT = "Purchase";

const NO_CLID_REASON =
  "sin ctwa_clid: la conversación no vino de un anuncio de WhatsApp";
const NOT_CONFIGURED_REASON =
  "atribución no configurada: falta el dataset de Meta o la conexión de WhatsApp";

type EmitOutcome = "sent" | "failed" | "skipped" | "dedup" | "error";

/**
 * Reporta un evento de una conversación. Público para que un fork pueda emitir
 * los suyos (p. ej. el espejo `InitiateCheckout` que documenta la guía) sin
 * reimplementar el dedup ni el manejo del acuse.
 */
export async function emitConversion(
  organizationId: string,
  conversationId: string,
  eventName: string,
  customData?: Record<string, unknown>
): Promise<EmitOutcome> {
  try {
    const E = schema.conversionEvent;
    const now = new Date();
    // Dedup atómico: si ya existe ese evento para esta conversación, no-op.
    const [event] = await getDb()
      .insert(E)
      // Con hora de reintento desde que nace: si el servidor se apaga a media llamada, el barrido lo retoma.
      .values({ id: newId("conversionEvent"), organizationId, conversationId, eventName, customData: customData ?? null, occurredAt: now, nextRunAt: new Date(now.getTime() + CLAIM_MS) })
      .onConflictDoNothing({ target: [E.organizationId, E.conversationId, E.eventName] })
      .returning();
    return event ? await deliver(event) : "dedup";
  } catch (err) {
    // Best-effort absoluto: ni siquiera un fallo de la base puede tumbar a
    // quien nos llamó (mover un lead de etapa).
    console.warn(`[capi] emitConversion(${eventName}) falló: ${err}`);
    return "error";
  }
}

type EventRow = typeof schema.conversionEvent.$inferSelect;

/** Mientras un proceso lo envía, nadie más lo toma. */
const CLAIM_MS = 10 * 60_000;
/** Meta rechaza lo que pasó hace más de 7 días; se deja un día de margen. */
const MAX_AGE_MS = 6 * 86_400_000;
const RETRY_MINUTES = [15, 60, 4 * 60, 12 * 60];

/** Cuándo volver a intentar, o null si ya no tiene caso. Pura, para fijarla en una prueba. */
export function nextAttempt(error: unknown, attempts: number, occurredAt: Date, now = new Date()): Date | null {
  // Un `Error` común es nuestro o un 200 sin acuse: repetirlo da lo mismo.
  if (!(error instanceof MetaApiError) || isPermanent(error)) return null;
  const at = new Date(now.getTime() + (RETRY_MINUTES[attempts - 1] ?? 24 * 60) * 60_000);
  return at.getTime() - occurredAt.getTime() < MAX_AGE_MS ? at : null;
}

async function deliver(event: EventRow): Promise<EmitOutcome> {
  const { organizationId, conversationId, eventName } = event;
  const E = schema.conversionEvent;
  const save = (values: Partial<typeof E.$inferInsert>) =>
    getDb().update(E).set({ nextRunAt: null, ...values }).where(scoped(E.organizationId, organizationId, eq(E.id, event.id)));
  const [attribution, settings, credentials] = [
    await getAttributionForConversation(organizationId, conversationId),
    await getCapiSettings(organizationId),
    await getCredentialsByOrg(organizationId),
  ];
  if (!attribution?.ctwaClid || !settings || !credentials) {
    await save({ status: "skipped", attributionId: attribution?.id ?? null, error: !attribution?.ctwaClid ? NO_CLID_REASON : NOT_CONFIGURED_REASON });
    return "skipped";
  }
  const occurredAt = event.occurredAt ?? event.createdAt;
  const attempts = event.attempts + 1;
  try {
    const ack = await sendBusinessMessagingEvent({
      datasetId: settings.datasetId,
      token: settings.token,
      event: {
        eventId: event.id,
        eventName,
        eventTime: Math.floor(occurredAt.getTime() / 1000),
        ctwaClid: attribution.ctwaClid,
        wabaId: credentials.wabaId,
        customData: event.customData ?? undefined,
      },
    });
    await save({ status: "sent", attempts, attributionId: attribution.id, sentAt: new Date(), fbTraceId: ack.fbTraceId, error: null });
    void recordEvent({ organizationId, type: "conversion.synced", subject: { type: "conversation", id: conversationId }, data: { event: eventName }, actorUserId: null, source: "meta", dedupeKey: `conversion:${event.id}:ok` });
    return "sent";
  } catch (err) {
    const retryAt = nextAttempt(err, attempts, occurredAt);
    await save({ status: "failed", attempts, nextRunAt: retryAt, attributionId: attribution.id, error: (err instanceof Error ? err.message : String(err)).slice(0, 500) });
    if (!retryAt) void recordEvent({ organizationId, type: "conversion.failed", subject: { type: "conversation", id: conversationId }, data: { event: eventName }, actorUserId: null, source: "meta", dedupeKey: `conversion:${event.id}:error` });
    console.warn(`[capi] fallo al reportar ${eventName} de ${conversationId}: ${err}`);
    return "failed";
  }
}

/** Reintenta lo que Meta no recibió. Tomar la fila y correr su hora es una sola escritura: dos procesos no la envían a la vez. */
export async function retryConversions(now = new Date(), limit = 50): Promise<number> {
  if (!atribucionEnabled()) return 0;
  const E = schema.conversionEvent;
  const db = getDb();
  const due = db.select({ id: E.id }).from(E).where(lte(E.nextRunAt, now)).orderBy(asc(E.nextRunAt)).limit(limit);
  const rows = await db.update(E).set({ nextRunAt: new Date(now.getTime() + CLAIM_MS) }).where(and(inArray(E.id, due), lte(E.nextRunAt, now))).returning();
  for (const row of rows) await deliver(row).catch((error) => console.warn(`[capi] reintento de ${row.id}: ${error}`));
  return rows.length;
}

/**
 * `custom_data` de un `Purchase` a partir del monto del trato. Pura y exportada
 * para fijar en un test la conversión centavos → unidades: Meta espera unidades
 * de la moneda (450.50) y la base guarda centavos enteros (45050).
 *
 * Sin monto (o en cero) devuelve solo la etapa: la venta se cuenta igual, pero
 * sin precio. Mandar `value: 0` no significa "no sé cuánto" — le enseña al
 * optimizador que las ventas de este negocio valen nada.
 */
export function purchaseCustomData(amount: {
  amountCents: number | null;
  currency: string | null;
}): Record<string, unknown> {
  const base = { lead_stage: "won" };
  if (amount.amountCents === null || amount.amountCents <= 0) return base;
  return {
    ...base,
    value: amount.amountCents / 100,
    ...(amount.currency ? { currency: amount.currency } : {}),
  };
}

/**
 * Punto de entrada desde la puerta única de etapas.
 *
 * Vive aquí y no en `stage-history.ts` para que aquel archivo siga siendo lo
 * que dice ser: la puerta que escribe `stage_id`. Y cuelga de esa puerta —y no
 * de donde el bot escribe la ficha, como en el fork del que viene esta idea—
 * porque así reportan IGUAL los cuatro caminos que mueven un lead: el dueño
 * arrastrando, el agente incluido, un cerebro externo por `/api/bot/*` y
 * cualquier quinto camino que alguien agregue mañana.
 */
export async function reportStageChange(input: {
  organizationId: string;
  leadId: string;
  contactId: string;
  toStageId: string;
  toStageKind: StageKind;
}): Promise<void> {
  if (!atribucionEnabled()) return;

  try {
    const settings = await getCapiSettings(input.organizationId);
    const isQualified =
      settings?.qualifiedStageId != null &&
      settings.qualifiedStageId === input.toStageId;
    const isWon = input.toStageKind === "won";
    if (!isQualified && !isWon) return;

    const db = getDb();
    // La conversación REAL del contacto (índice único parcial: una por
    // contacto). Las del Laboratorio (`is_test`) no entran aquí — mismo
    // guardrail que el sender: una conversación de prueba jamás toca el
    // mundo real.
    const rows = await db
      .select({
        conversationId: schema.conversation.id,
        amountCents: schema.lead.amountCents,
        currency: schema.lead.currency,
      })
      .from(schema.lead)
      .innerJoin(
        schema.conversation,
        and(
          eq(schema.conversation.organizationId, schema.lead.organizationId),
          eq(schema.conversation.contactId, schema.lead.contactId),
          eq(schema.conversation.isTest, false)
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

    const row = rows[0];
    // Sin conversación de WhatsApp no hay `ctwa_clid` posible ni nada que
    // atribuir (p. ej. un prospecto capturado a mano que nunca escribió).
    if (!row) return;

    if (isWon) {
      await emitConversion(
        input.organizationId,
        row.conversationId,
        PURCHASE_EVENT,
        purchaseCustomData(row)
      );
      return;
    }

    await emitConversion(
      input.organizationId,
      row.conversationId,
      QUALIFIED_EVENT,
      { lead_stage: "qualified" }
    );
  } catch (err) {
    console.warn(`[capi] reportStageChange(${input.leadId}) falló: ${err}`);
  }
}

/* ---------------- Actividad reciente (solo lectura) ---------------- */

export type ConversionActivityRow = {
  id: string;
  conversationId: string;
  eventName: string;
  /** Nombre del contacto; null si la conversación ya no existe. */
  contactName: string | null;
  /** Titular del anuncio de origen, si se capturó. */
  adHeadline: string | null;
  status: "pending" | "sent" | "failed" | "skipped";
  /** Momento a mostrar: el envío si ocurrió, si no la creación. */
  at: string;
  fbTraceId: string | null;
  error: string | null;
};

/** Tope duro: es un panel de monitoreo, no un export. */
const ACTIVITY_MAX_LIMIT = 50;
export const ACTIVITY_DEFAULT_LIMIT = 25;

/** Pura y exportada para probar el fallback de fecha sin tocar la base. */
export function toConversionActivityRow(row: {
  id: string;
  conversationId: string;
  eventName: string;
  status: string;
  error: string | null;
  fbTraceId: string | null;
  sentAt: Date | null;
  createdAt: Date;
  contactName: string | null;
  adHeadline: string | null;
}): ConversionActivityRow {
  return {
    id: row.id,
    conversationId: row.conversationId,
    eventName: row.eventName,
    contactName: row.contactName,
    adHeadline: row.adHeadline,
    status: row.status as "pending" | "sent" | "failed" | "skipped",
    at: (row.sentAt ?? row.createdAt).toISOString(),
    fbTraceId: row.fbTraceId,
    error: row.error,
  };
}

/** Últimas conversiones de la organización, la más reciente primero. */
export async function listConversionActivity(
  organizationId: string,
  limit = ACTIVITY_DEFAULT_LIMIT
): Promise<ConversionActivityRow[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.conversionEvent.id,
      conversationId: schema.conversionEvent.conversationId,
      eventName: schema.conversionEvent.eventName,
      status: schema.conversionEvent.status,
      error: schema.conversionEvent.error,
      fbTraceId: schema.conversionEvent.fbTraceId,
      sentAt: schema.conversionEvent.sentAt,
      createdAt: schema.conversionEvent.createdAt,
      contactName: schema.contact.name,
      adHeadline: schema.adAttribution.headline,
    })
    .from(schema.conversionEvent)
    .leftJoin(
      schema.conversation,
      eq(schema.conversation.id, schema.conversionEvent.conversationId)
    )
    .leftJoin(
      schema.contact,
      eq(schema.contact.id, schema.conversation.contactId)
    )
    .leftJoin(
      schema.adAttribution,
      eq(schema.adAttribution.conversationId, schema.conversionEvent.conversationId)
    )
    .where(scoped(schema.conversionEvent.organizationId, organizationId))
    .orderBy(desc(schema.conversionEvent.createdAt))
    .limit(Math.min(Math.max(limit, 1), ACTIVITY_MAX_LIMIT));

  return rows.map(toConversionActivityRow);
}

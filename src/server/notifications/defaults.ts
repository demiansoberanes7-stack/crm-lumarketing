import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { EVENTS, SYSTEM_GROUPS, type EventDefinition, type EventType, type RuleRecipients } from "@/lib/notifications/catalog";

const to = (value: Partial<RuleRecipients>): RuleRecipients => ({ responsible: false, admins: false, groupIds: [], userIds: [], ...value });
const RESPONSIBLE = to({ responsible: true });
const ADMINS = to({ admins: true });
const BOTH = to({ responsible: true, admins: true });

type DefaultRule = Partial<Pick<typeof schema.alertRule.$inferInsert, "cooldownMinutes" | "minCount" | "windowMinutes" | "active" | "maxPerDay">> & {
  type: EventType;
  name: string;
  recipients: RuleRecipients;
};

/**
 * Reglas con las que nace cada negocio. Todas se pueden apagar o ajustar; la
 * persona responsable es la que recibe casi todo, para que nadie más se sature.
 */
export const DEFAULT_RULES: DefaultRule[] = [
  { type: "contact.assigned", name: "Te asignaron un contacto", recipients: RESPONSIBLE, cooldownMinutes: 0 },
  { type: "contact.at_risk", name: "Cliente en riesgo", recipients: BOTH, cooldownMinutes: 10_080 },
  { type: "lead.created", name: "Prospecto nuevo", recipients: RESPONSIBLE },
  { type: "lead.won", name: "Prospecto ganado", recipients: ADMINS },
  { type: "lead.lost", name: "Prospecto perdido", recipients: ADMINS, active: false },
  { type: "lead.stale", name: "Prospecto sin seguimiento", recipients: RESPONSIBLE, cooldownMinutes: 1440 },
  { type: "property.submitted", name: "Propiedad por aprobar", recipients: ADMINS, cooldownMinutes: 0 },
  { type: "conversation.message", name: "Mensaje nuevo de un cliente", recipients: RESPONSIBLE, cooldownMinutes: 15, maxPerDay: 60 },
  { type: "quote.sent", name: "Cotización enviada", recipients: ADMINS, active: false },
  { type: "quote.expired", name: "Cotización vencida", recipients: RESPONSIBLE },
  { type: "task.due_soon", name: "Tarea por vencer", recipients: RESPONSIBLE },
  { type: "project.late", name: "Proyecto atrasado", recipients: RESPONSIBLE, cooldownMinutes: 1440 },
  { type: "booking.soon", name: "Cita próxima", recipients: RESPONSIBLE, cooldownMinutes: 0 },
  { type: "campaign.finished", name: "Terminó un envío masivo", recipients: ADMINS, cooldownMinutes: 0 },
  { type: "campaign.failed", name: "Envío masivo con errores", recipients: ADMINS, cooldownMinutes: 0 },
  { type: "team.joined", name: "Persona nueva en el equipo", recipients: ADMINS, cooldownMinutes: 0 },
  { type: "conversation.unanswered", name: "Cliente esperando respuesta", recipients: RESPONSIBLE },
  { type: "conversation.handoff", name: "Markitos pide una persona", recipients: RESPONSIBLE },
  { type: "message.failed", name: "Mensaje sin enviar", recipients: RESPONSIBLE },
  { type: "quote.accepted", name: "Cotización aceptada", recipients: BOTH, cooldownMinutes: 0 },
  { type: "quote.rejected", name: "Cotización rechazada", recipients: BOTH, cooldownMinutes: 0 },
  { type: "quote.expiring", name: "Cotización por vencer", recipients: RESPONSIBLE },
  { type: "payment.created", name: "Pago recibido", recipients: ADMINS, cooldownMinutes: 0 },
  { type: "charge.overdue", name: "Cobro atrasado", recipients: ADMINS },
  { type: "task.assigned", name: "Te asignaron una tarea", recipients: RESPONSIBLE, cooldownMinutes: 0 },
  { type: "task.overdue", name: "Tarea vencida", recipients: RESPONSIBLE },
  { type: "project.created", name: "Proyecto nuevo", recipients: RESPONSIBLE },
  { type: "booking.created", name: "Cita nueva", recipients: RESPONSIBLE, cooldownMinutes: 0 },
  { type: "booking.updated", name: "Cita modificada", recipients: RESPONSIBLE, cooldownMinutes: 5 },
  { type: "automation.failed", name: "Automatización con fallos", recipients: ADMINS, cooldownMinutes: 60 },
  { type: "ai.failed", name: "La IA no pudo responder", recipients: ADMINS, cooldownMinutes: 60 },
  { type: "connection.failed", name: "Conexión con problemas", recipients: ADMINS, cooldownMinutes: 240 },
  // Un webhook se reintenta solo: un tropiezo aislado no amerita un aviso.
  { type: "webhook.failed", name: "Webhooks con fallos repetidos", recipients: ADMINS, minCount: 3, windowMinutes: 60, cooldownMinutes: 240 },
  { type: "system.error", name: "Errores internos repetidos", recipients: ADMINS, minCount: 3, windowMinutes: 10, cooldownMinutes: 60 },
  { type: "system.worker_stopped", name: "Tarea interna detenida", recipients: ADMINS, cooldownMinutes: 240 },
];

const ready = new Set<string>();

/** Idempotente: `system_key` es único por negocio y una regla ya ajustada no se pisa. */
export async function ensureNotificationDefaults(organizationId: string): Promise<void> {
  if (ready.has(organizationId)) return;
  const { primaryInstance } = await import("@/server/auth/on-signup");
  const primary = (await primaryInstance())?.organizationId === organizationId;
  const rules = DEFAULT_RULES.filter(({ type }) => primary || EVENTS[type].scope === "empresa");
  const db = getDb();
  await db.insert(schema.alertRule).values(rules.map(({ type, ...rule }) => {
    const event: EventDefinition = EVENTS[type];
    return {
      id: newId("alertRule"),
      organizationId,
      scope: event.scope,
      systemKey: type,
      eventType: type,
      priority: event.priority,
      thresholdMinutes: event.threshold?.defaultMinutes ?? null,
      ...rule,
    };
  })).onConflictDoNothing();
  await db.insert(schema.notificationGroup).values(Object.entries(SYSTEM_GROUPS).map(([systemKey, name]) => ({
    id: newId("notificationGroup"), organizationId, systemKey, name,
  }))).onConflictDoNothing();
  ready.add(organizationId);
}

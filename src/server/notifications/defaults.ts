import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { EVENTS, SYSTEM_GROUPS, type EventDefinition, type EventType, type RuleRecipients } from "@/lib/notifications/catalog";

const to = (value: Partial<RuleRecipients>): RuleRecipients => ({ responsible: false, admins: false, groupIds: [], userIds: [], ...value });
const RESPONSIBLE = to({ responsible: true });
const ADMINS = to({ admins: true });
const BOTH = to({ responsible: true, admins: true });

type DefaultRule = Partial<Pick<typeof schema.alertRule.$inferInsert, "cooldownMinutes" | "minCount" | "windowMinutes" | "active" | "maxPerDay" | "channels">> & {
  type: EventType;
  name: string;
  recipients: RuleRecipients;
};

/**
 * Reglas con las que nace cada negocio. Todas se pueden apagar o ajustar; la
 * persona responsable es la que recibe casi todo, para que nadie más se sature.
 */
export const DEFAULT_RULES: DefaultRule[] = [
  { type: "saas.due_soon", name: "Negocio por vencer", recipients: ADMINS, cooldownMinutes: 1440 },
  { type: "saas.overdue", name: "Negocio vencido", recipients: ADMINS, cooldownMinutes: 1440 },
  { type: "supply.low", name: "Insumo por terminarse", recipients: ADMINS, cooldownMinutes: 1440 },
  { type: "supply.out", name: "Insumo agotado", recipients: ADMINS, cooldownMinutes: 1440 },
  { type: "production.created", name: "Elaboración registrada", recipients: ADMINS, cooldownMinutes: 0, active: false },
  { type: "branch.product_out", name: "Producto agotado en una sucursal", recipients: ADMINS, cooldownMinutes: 1440 },
  { type: "offer.created", name: "Oferta nueva por una propiedad", recipients: BOTH, cooldownMinutes: 0 },
  { type: "contact.customer", name: "Cliente nuevo", recipients: ADMINS, cooldownMinutes: 0 },
  { type: "contact.birthday", name: "Cumpleaños de un cliente", recipients: RESPONSIBLE, cooldownMinutes: 1440 },
  { type: "email.received", name: "Correo nuevo en el buzón", recipients: ADMINS, cooldownMinutes: 15, maxPerDay: 40, active: false },
  { type: "comment.created", name: "Comentario nuevo en tus páginas", recipients: ADMINS, cooldownMinutes: 15, active: false },
  { type: "review.created", name: "Reseña nueva en Google", recipients: ADMINS, cooldownMinutes: 0 },
  { type: "contract.created", name: "Contrato guardado", recipients: ADMINS, cooldownMinutes: 0, active: false },
  { type: "charge.due_soon", name: "Cobro por vencer", recipients: ADMINS, cooldownMinutes: 1440 },
  { type: "debt.due_soon", name: "Pago de una deuda próximo", recipients: BOTH, cooldownMinutes: 1440 },
  { type: "rent.ending", name: "Contrato de renta por terminar", recipients: BOTH, cooldownMinutes: 1440 },
  { type: "task.completed", name: "Tarea terminada", recipients: ADMINS, cooldownMinutes: 60, active: false },
  { type: "project.due_soon", name: "Entrega de proyecto próxima", recipients: RESPONSIBLE, cooldownMinutes: 1440 },
  { type: "survey.answered", name: "Encuesta de entrega contestada", recipients: BOTH, cooldownMinutes: 0 },
  { type: "project.client_note", name: "Nota de un cliente en su proyecto", recipients: BOTH, cooldownMinutes: 0, maxPerDay: 40 },
  { type: "team.login", name: "Alguien entró al CRM", recipients: ADMINS, cooldownMinutes: 0, active: false },
  { type: "backup.failed", name: "Falló un respaldo", recipients: ADMINS, cooldownMinutes: 720 },
  { type: "contact.assigned", name: "Te asignaron un contacto", recipients: RESPONSIBLE, cooldownMinutes: 0 },
  { type: "contact.request", name: "Un cliente pidió que lo atiendan", recipients: RESPONSIBLE, cooldownMinutes: 0 },
  { type: "contact.at_risk", name: "Cliente en riesgo", recipients: BOTH, cooldownMinutes: 10_080 },
  { type: "lead.created", name: "Prospecto nuevo", recipients: RESPONSIBLE },
  { type: "lead.won", name: "Prospecto ganado", recipients: ADMINS },
  { type: "lead.lost", name: "Prospecto perdido", recipients: ADMINS, active: false },
  { type: "lead.stale", name: "Prospecto sin seguimiento", recipients: RESPONSIBLE, cooldownMinutes: 1440 },
  { type: "advisor.applied", name: "Alguien quiere ser asesor", recipients: ADMINS, cooldownMinutes: 0 },
  { type: "property.submitted", name: "Propiedad por aprobar", recipients: ADMINS, cooldownMinutes: 0 },
  { type: "conversation.message", name: "Mensaje nuevo de un cliente", recipients: RESPONSIBLE, cooldownMinutes: 1, maxPerDay: 200, channels: ["push"] },
  { type: "quote.sent", name: "Cotización enviada", recipients: ADMINS, active: false },
  { type: "quote.expired", name: "Cotización vencida", recipients: RESPONSIBLE },
  { type: "task.due_soon", name: "Tarea por vencer", recipients: RESPONSIBLE },
  { type: "project.late", name: "Proyecto atrasado", recipients: RESPONSIBLE, cooldownMinutes: 1440 },
  { type: "booking.soon", name: "Cita próxima", recipients: RESPONSIBLE, cooldownMinutes: 0 },
  { type: "campaign.finished", name: "Terminó un envío masivo", recipients: ADMINS, cooldownMinutes: 0 },
  { type: "campaign.failed", name: "Envío masivo con errores", recipients: ADMINS, cooldownMinutes: 0 },
  { type: "post.failed", name: "Publicación con error", recipients: BOTH, cooldownMinutes: 0 },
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
  { type: "booking.unresolved", name: "¿Se hizo la cita?", recipients: RESPONSIBLE, cooldownMinutes: 0, maxPerDay: 40, channels: ["push"] },
  { type: "task.unresolved", name: "¿Se hizo la tarea?", recipients: RESPONSIBLE, cooldownMinutes: 0, maxPerDay: 40, channels: ["push"] },
  // Uno por hora durante todo el día son 24: el tope normal los cortaría. Sin correo: esa lista es del negocio y esto es personal.
  { type: "reminder.due", name: "Recordatorio", recipients: RESPONSIBLE, cooldownMinutes: 0, maxPerDay: 200, channels: ["push"] },
  { type: "project.created", name: "Proyecto nuevo", recipients: RESPONSIBLE },
  { type: "booking.created", name: "Cita nueva", recipients: BOTH, cooldownMinutes: 0 },
  { type: "booking.updated", name: "Cita modificada", recipients: RESPONSIBLE, cooldownMinutes: 5 },
  { type: "automation.failed", name: "Automatización con fallos", recipients: ADMINS, cooldownMinutes: 60 },
  { type: "ai.failed", name: "La IA no pudo responder", recipients: ADMINS, cooldownMinutes: 60 },
  { type: "connection.failed", name: "Conexión con problemas", recipients: ADMINS, cooldownMinutes: 240 },
  // Un webhook se reintenta solo: un tropiezo aislado no amerita un aviso.
  { type: "webhook.failed", name: "Webhooks con fallos repetidos", recipients: ADMINS, minCount: 3, windowMinutes: 60, cooldownMinutes: 240 },
  { type: "system.error", name: "Errores internos repetidos", recipients: ADMINS, minCount: 3, windowMinutes: 10, cooldownMinutes: 60 },
  { type: "provider.down", name: "Servicio externo sin respuesta", recipients: ADMINS, cooldownMinutes: 60 },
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

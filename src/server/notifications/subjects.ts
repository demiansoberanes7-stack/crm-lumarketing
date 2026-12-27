import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { formatMoneyCents } from "@/lib/money";
import type { EventType } from "@/lib/notifications/catalog";
import { getBranding } from "@/server/branding";
import { getBusinessSettings } from "@/server/business-settings";

/** Registro al que se refiere un evento, con lo justo para decir de qué se trata. */
export type Subject = {
  label: string;
  detail?: string | null;
  href: string | null;
  contactId: string | null;
  /** Asesores que pueden abrirlo: la misma regla que `advisor-scope.ts`. */
  owners: string[];
  /** Un miembro no entra a este módulo aunque el cliente sea suyo. */
  adminOnly?: boolean;
  /** No es un registro de un cliente: lo puede recibir quien administración elija. */
  open?: boolean;
  /** Datos frescos para las condiciones de la regla. */
  facts?: Record<string, number | string>;
};

const people = (...ids: (string | null | undefined)[]) => [...new Set(ids.filter((id): id is string => Boolean(id)))];
type Executor = Pick<ReturnType<typeof getDb>, "select">;

/** `null` = ya no existe, está archivado o es de prueba: no hay nada que avisar. */
export async function loadSubject(db: Executor, organizationId: string, type: string | null, id: string | null): Promise<Subject | null> {
  if (!type || !id) return { label: "", href: null, contactId: null, owners: [], open: true };
  const { contact, conversation, quote, charge, payment, expense, project, projectTask, booking } = schema;
  const contactJoin = { name: contact.name, assigned: contact.assignedUserId };
  const amount = async (cents: number) => formatMoneyCents(cents, (await getBranding(organizationId)).currency);

  switch (type) {
    case "contact": {
      const [row] = await db.select({ ...contactJoin, archivedAt: contact.archivedAt }).from(contact)
        .where(scoped(contact.organizationId, organizationId, eq(contact.id, id))).limit(1);
      return row && !row.archivedAt ? { label: row.name, href: `/contacts?contact=${id}`, contactId: id, owners: people(row.assigned) } : null;
    }
    case "conversation": {
      const [row] = await db.select({ ...contactJoin, contactId: conversation.contactId, isTest: conversation.isTest }).from(conversation)
        .innerJoin(contact, eq(contact.id, conversation.contactId))
        .where(scoped(conversation.organizationId, organizationId, eq(conversation.id, id))).limit(1);
      return row && !row.isTest ? { label: row.name, href: `/inbox?contact=${row.contactId}`, contactId: row.contactId, owners: people(row.assigned) } : null;
    }
    case "quote": {
      const [row] = await db.select({ ...contactJoin, contactId: quote.contactId, number: quote.quoteNumber, total: quote.total, currency: quote.currency, createdBy: quote.createdBy }).from(quote)
        .leftJoin(contact, eq(contact.id, quote.contactId))
        .where(scoped(quote.organizationId, organizationId, eq(quote.id, id))).limit(1);
      return row ? {
        label: `${row.number}${row.name ? ` de ${row.name}` : ""}`,
        detail: formatMoneyCents(row.total, row.currency),
        href: `/quotes?q=${encodeURIComponent(row.number)}`,
        contactId: row.contactId,
        owners: people(row.assigned, row.createdBy),
        facts: { total: row.total },
      } : null;
    }
    case "charge": {
      const [row] = await db.select({ ...contactJoin, contactId: charge.contactId, concept: charge.concept, total: charge.totalAmount, paid: charge.paidAmount }).from(charge)
        .leftJoin(contact, eq(contact.id, charge.contactId))
        .where(scoped(charge.organizationId, organizationId, eq(charge.id, id))).limit(1);
      return row ? {
        label: row.name ?? row.concept,
        detail: `Saldo pendiente: ${await amount(row.total - row.paid)}`,
        href: "/balance", contactId: row.contactId, owners: people(row.assigned), adminOnly: true,
        facts: { pendiente: row.total - row.paid },
      } : null;
    }
    case "payment": {
      const [row] = await db.select({ ...contactJoin, contactId: payment.contactId, monto: payment.monto }).from(payment)
        .leftJoin(contact, eq(contact.id, payment.contactId))
        .where(scoped(payment.organizationId, organizationId, eq(payment.id, id))).limit(1);
      return row ? { label: `${await amount(row.monto)}${row.name ? ` de ${row.name}` : ""}`, href: "/balance", contactId: row.contactId, owners: people(row.assigned), adminOnly: true } : null;
    }
    case "expense": {
      const [row] = await db.select({ monto: expense.monto, categoria: expense.categoria }).from(expense)
        .where(scoped(expense.organizationId, organizationId, eq(expense.id, id))).limit(1);
      return row ? { label: `${await amount(row.monto)} en ${row.categoria}`, href: "/balance", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "project": {
      const [row] = await db.select({ name: project.name, assigned: project.assignedUserId, contactId: project.contactId, archivedAt: project.archivedAt }).from(project)
        .where(scoped(project.organizationId, organizationId, eq(project.id, id))).limit(1);
      return row && !row.archivedAt ? { label: row.name, href: `/projects?projectId=${id}`, contactId: row.contactId, owners: people(row.assigned) } : null;
    }
    case "task": {
      const [row] = await db.select({ title: projectTask.title, assignee: projectTask.assigneeId, projectId: projectTask.projectId, contactId: projectTask.contactId, archivedAt: projectTask.archivedAt, projectOwner: project.assignedUserId, projectName: project.name }).from(projectTask)
        .leftJoin(project, eq(project.id, projectTask.projectId))
        .where(scoped(projectTask.organizationId, organizationId, eq(projectTask.id, id))).limit(1);
      return row && !row.archivedAt ? {
        label: row.title,
        detail: row.projectName ? `Proyecto: ${row.projectName}` : null,
        href: row.projectId ? `/projects?projectId=${row.projectId}&taskId=${id}` : "/tareas",
        contactId: row.contactId,
        owners: people(row.assignee, row.projectOwner),
      } : null;
    }
    case "booking": {
      const [row] = await db.select({ ...contactJoin, title: booking.title, kind: booking.kind, isTest: booking.isTest, contactId: booking.contactId, userId: booking.userId, at: booking.scheduledAt }).from(booking)
        .leftJoin(contact, eq(contact.id, booking.contactId))
        .where(scoped(booking.organizationId, organizationId, eq(booking.id, id))).limit(1);
      if (!row || row.isTest || row.kind === "block") return null;
      const { timezone } = await getBusinessSettings(organizationId);
      return {
        label: row.name ?? row.title ?? "Sin nombre",
        detail: new Intl.DateTimeFormat("es-MX", { timeZone: timezone, weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(row.at),
        href: "/bookings", contactId: row.contactId, owners: people(row.userId, row.assigned),
      };
    }
    case "property": {
      const p = schema.catalogProduct;
      const [row] = await db.select({ name: p.name }).from(p).where(scoped(p.organizationId, organizationId, eq(p.id, id))).limit(1);
      return row ? { label: row.name, href: "/catalog?porAprobar=1", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "campaign": {
      const c = schema.broadcastCampaign;
      const [row] = await db.select({ name: c.name }).from(c).where(scoped(c.organizationId, organizationId, eq(c.id, id))).limit(1);
      return row ? { label: row.name, href: "/broadcasts", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "member": {
      const [row] = await db.select({ name: schema.user.name }).from(schema.member).innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
        .where(scoped(schema.member.organizationId, organizationId, eq(schema.member.id, id))).limit(1);
      return row ? { label: row.name, href: "/settings/team", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "connection":
    case "webhook":
    case "route":
    case "worker":
      return {
        label: type === "webhook" ? "" : id,
        href: type === "connection" ? "/settings/connections" : type === "webhook" ? "/settings/webhooks" : "/settings/diagnostics",
        contactId: null,
        owners: [],
        open: true,
      };
    default:
      return null;
  }
}

const TITLES: Record<EventType, string> = {
  "contact.assigned": "Te asignaron a",
  "contact.at_risk": "Cliente en riesgo",
  "lead.created": "Prospecto nuevo",
  "lead.priority_changed": "Cambió la prioridad",
  "lead.amount_changed": "Cambió el monto",
  "lead.stage_changed": "Cambió de etapa",
  "lead.won": "Prospecto ganado",
  "lead.lost": "Prospecto perdido",
  "lead.stale": "Sin seguimiento",
  "property.submitted": "Propiedad por aprobar",
  "conversation.message": "Mensaje nuevo de",
  "quote.sent": "Cotización enviada",
  "quote.expired": "Cotización vencida",
  "task.due_soon": "Tarea por vencer",
  "project.late": "Proyecto atrasado",
  "booking.soon": "Cita próxima",
  "campaign.finished": "Terminó el envío",
  "campaign.failed": "Envío con errores",
  "team.joined": "Se unió al equipo",
  "conversation.unanswered": "Espera respuesta",
  "conversation.handoff": "Markitos pide una persona",
  "message.failed": "No se pudo enviar un mensaje",
  "quote.accepted": "Cotización aceptada",
  "quote.rejected": "Cotización rechazada",
  "quote.expiring": "Cotización por vencer",
  "payment.created": "Pago recibido",
  "expense.created": "Gasto registrado",
  "charge.overdue": "Cobro atrasado",
  "task.assigned": "Tarea asignada",
  "task.overdue": "Tarea vencida",
  "project.created": "Proyecto nuevo",
  "project.stage_changed": "Proyecto en otra etapa",
  "booking.created": "Cita nueva",
  "booking.updated": "Cita modificada",
  "automation.failed": "Falló una automatización",
  "ai.failed": "La IA no pudo responder",
  "connection.failed": "Falló la conexión",
  "webhook.failed": "Webhooks con fallos",
  "system.error": "Error interno",
  "system.worker_stopped": "Tarea interna detenida",
};

export function composeTitle(type: EventType, subject: Subject): string {
  return (subject.label ? `${TITLES[type]}: ${subject.label}` : TITLES[type]).slice(0, 200);
}

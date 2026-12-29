import { PROVIDERS, providerDefinition, type ProviderId } from "@/lib/providers/catalog";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { featureOn } from "@/server/features";
import { eq, isNotNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { formatMoneyCents } from "@/lib/money";
import { reminderMoment } from "@/lib/reminders";
import type { EventType } from "@/lib/notifications/catalog";
import { getBranding } from "@/server/branding";
import { getBusinessSettings } from "@/server/business-settings";
import { FOLLOW_UP_PARAM } from "@/lib/outcomes";
import { needsFollowUp } from "@/server/outcomes/service";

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
      // Lo que escribió el cliente no se copia: el aviso puede salir en una pantalla bloqueada.
      const [row] = await db.select({ ...contactJoin, contactId: conversation.contactId, isTest: conversation.isTest,
        channel: conversation.channel }).from(conversation)
        .innerJoin(contact, eq(contact.id, conversation.contactId))
        .where(scoped(conversation.organizationId, organizationId, eq(conversation.id, id))).limit(1);
      return row && !row.isTest ? { label: row.name, detail: `Por ${CHANNEL_LABEL[row.channel as Channel] ?? row.channel}.`, href: `/inbox?contact=${row.contactId}`, contactId: row.contactId, owners: people(row.assigned) } : null;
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
      const [row] = await db.select({ ...contactJoin, contactId: charge.contactId, concept: charge.concept, total: charge.totalAmount, paid: charge.paidAmount, currency: charge.currency }).from(charge)
        .leftJoin(contact, eq(contact.id, charge.contactId))
        .where(scoped(charge.organizationId, organizationId, eq(charge.id, id))).limit(1);
      return row ? {
        label: row.name ?? row.concept,
        detail: `Saldo pendiente: ${formatMoneyCents(row.total - row.paid, row.currency)}`,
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
    case "task":
    case "task_done": {
      const [row] = await db.select({ title: projectTask.title, assignee: projectTask.assigneeId, projectId: projectTask.projectId, contactId: projectTask.contactId, archivedAt: projectTask.archivedAt, projectOwner: project.assignedUserId, projectName: project.name }).from(projectTask)
        .leftJoin(project, eq(project.id, projectTask.projectId))
        .where(scoped(projectTask.organizationId, organizationId, eq(projectTask.id, id))).limit(1);
      return row && (type === "task_done" || !row.archivedAt) ? {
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
    case "booking_follow_up":
    case "task_follow_up": {
      // Ya le pusieron resultado o la movieron: no hay nada que preguntar.
      const kind = type === "booking_follow_up" ? "cita" : "tarea";
      if (!(await needsFollowUp(organizationId, kind, id))) return null;
      const subject = await loadSubject(db, organizationId, kind === "cita" ? "booking" : "task", id);
      return subject && {
        ...subject,
        detail: [subject.detail && `${subject.detail}.`, "Entra para decir si se hizo, se reagenda, se da por concluida o no se realizó."].filter(Boolean).join(" "),
        href: `${kind === "cita" ? "/bookings" : "/tareas"}?${FOLLOW_UP_PARAM}=${encodeURIComponent(id)}`,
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
    case "advisor_application": {
      const A = schema.advisorApplication;
      const [row] = await db.select({ name: A.name, status: A.status }).from(A).where(scoped(A.organizationId, organizationId, eq(A.id, id))).limit(1);
      return row?.status === "pendiente" ? { label: row.name, href: "/settings/roles", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "member": {
      const [row] = await db.select({ name: schema.user.name }).from(schema.member).innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
        .where(scoped(schema.member.organizationId, organizationId, eq(schema.member.id, id))).limit(1);
      return row ? { label: row.name, href: "/settings/team", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "supply": {
      const [row] = await db.select({
        name: sql<string>`m.name`, unit: sql<string>`m.unit`, minimum: sql<string | null>`m.minimum_quantity`, active: sql<boolean>`m.active`,
        stock: sql<string>`(select coalesce(sum(v.quantity_delta), 0) from modulo_insumos_movement v where v.material_id = m.id and v.organization_id = m.organization_id)`,
      }).from(sql`modulo_insumos_material m`).where(sql`m.organization_id = ${organizationId} and m.id = ${id}`).limit(1);
      if (!row?.active) return null;
      const quantity = (value: string) => Number(value).toLocaleString("es-MX", { maximumFractionDigits: 2 });
      return {
        label: row.name, detail: `Quedan ${quantity(row.stock)} ${row.unit}${row.minimum === null ? "" : ` y el mínimo es ${quantity(row.minimum)}`}.`,
        href: "/modulo-insumos", contactId: null, owners: [], adminOnly: true, facts: { quedan: Number(row.stock) },
      };
    }
    case "production": {
      const [row] = await db.select({ pieces: sql<number>`p.pieces`, name: sql<string | null>`(select i.name from modulo_insumos_instructive i where i.id = p.instruction_id and i.organization_id = p.organization_id)` })
        .from(sql`modulo_insumos_production p`).where(sql`p.organization_id = ${organizationId} and p.id = ${id}`).limit(1);
      return row ? { label: `${row.pieces} de ${row.name ?? "un instructivo eliminado"}`, href: "/modulo-insumos", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "branch_product": {
      const i = schema.branchInventory;
      const [row] = await db.select({ product: schema.catalogProduct.name, branch: schema.branch.name, quantity: i.quantity }).from(i)
        .innerJoin(schema.catalogProduct, eq(schema.catalogProduct.id, i.productId)).innerJoin(schema.branch, eq(schema.branch.id, i.branchId))
        .where(scoped(i.organizationId, organizationId, eq(i.id, id))).limit(1);
      return row && row.quantity <= 0 ? { label: row.product, detail: `Sucursal ${row.branch}`, href: "/branches", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "offer": {
      const o = schema.propertyOffer;
      const [row] = await db.select({ ...contactJoin, contactId: o.contactId, advisor: o.advisorUserId, property: schema.catalogProduct.name }).from(o)
        .leftJoin(contact, eq(contact.id, o.contactId)).leftJoin(schema.catalogProduct, eq(schema.catalogProduct.id, o.propertyId))
        .where(scoped(o.organizationId, organizationId, eq(o.id, id))).limit(1);
      return row ? { label: row.property ?? row.name ?? "", detail: row.name ? `De ${row.name}` : null, href: "/ofertas", contactId: row.contactId, owners: people(row.advisor, row.assigned) } : null;
    }
    case "mailbox": {
      const [row] = await db.select({ label: schema.emailAccount.label }).from(schema.emailAccount)
        .where(scoped(schema.emailAccount.organizationId, organizationId, eq(schema.emailAccount.id, id))).limit(1);
      return row ? { label: row.label, href: "/email", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "comment": {
      const [row] = await db.select({ platform: schema.socialComment.platform, repliedAt: schema.socialComment.repliedAt }).from(schema.socialComment)
        .where(scoped(schema.socialComment.organizationId, organizationId, eq(schema.socialComment.id, id))).limit(1);
      return row && !row.repliedAt ? { label: row.platform.charAt(0).toUpperCase() + row.platform.slice(1), href: "/inbox", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "review": {
      const r = schema.googleBusinessReview;
      const [row] = await db.select({ rating: r.rating }).from(r).where(scoped(r.organizationId, organizationId, eq(r.id, id))).limit(1);
      return row ? { label: row.rating ? `${row.rating} de 5 estrellas` : "", href: "/settings/google-business", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "contract": {
      const c = schema.contractDocument;
      const [row] = await db.select({ title: c.title, contactId: c.contactId }).from(c).where(scoped(c.organizationId, organizationId, eq(c.id, id))).limit(1);
      return row ? { label: row.title, href: "/contratos", contactId: row.contactId, owners: [], adminOnly: true } : null;
    }
    case "debt": {
      const d = schema.companyDebt;
      const [row] = await db.select({ concept: d.concept, creditor: d.creditor, payment: d.paymentAmount, remaining: d.remainingAmount, currency: d.currency, responsible: d.responsibleUserId }).from(d)
        .where(scoped(d.organizationId, organizationId, eq(d.id, id))).limit(1);
      return row ? { label: row.concept, detail: `${formatMoneyCents(row.payment ?? row.remaining, row.currency)} a ${row.creditor}`, href: "/balance", contactId: null, owners: people(row.responsible), adminOnly: true } : null;
    }
    case "rent": {
      const r = schema.rentalContract;
      const [row] = await db.select({ tenant: r.tenantName, end: r.endDate, contactId: r.contactId, assigned: r.assignedUserId }).from(r)
        .where(scoped(r.organizationId, organizationId, eq(r.id, id))).limit(1);
      return row ? { label: row.tenant, detail: row.end ? `Termina el ${new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${String(row.end).slice(0, 10)}T12:00:00Z`))}` : null, href: "/balance", contactId: row.contactId, owners: people(row.assigned), adminOnly: true } : null;
    }
    case "subscription": {
      if (!featureOn("saas")) return null;
      // De toda la instancia: la regla solo existe en el negocio principal.
      const [row] = await db.select({ name: schema.organization.name, plan: schema.saasPlan.name, status: schema.saasSubscription.status }).from(schema.saasSubscription)
        .innerJoin(schema.organization, eq(schema.organization.id, schema.saasSubscription.organizationId)).innerJoin(schema.saasPlan, eq(schema.saasPlan.id, schema.saasSubscription.planId))
        .where(eq(schema.saasSubscription.organizationId, id)).limit(1);
      return row && row.status !== "suspendido" ? { label: row.name, detail: `Plan ${row.plan}${row.status === "prueba" ? ", en prueba" : ""}`, href: "/settings/saas", contactId: null, owners: [], adminOnly: true } : null;
    }
    case "reminder": {
      const r = schema.reminder;
      const [row] = await db.select().from(r).where(scoped(r.organizationId, organizationId, eq(r.id, id), eq(r.active, true))).limit(1);
      // Ya lo marcó como hecho, lo pausó o lo cambió de hora: no hay nada que recordar.
      if (!row?.pendingAt) return null;
      const when = reminderMoment(row.pendingAt, (await getBusinessSettings(organizationId)).timezone);
      return { label: row.title, detail: [`Era para el ${when}.`, row.notes?.slice(0, 300)].filter(Boolean).join(" "), href: "/recordatorios", contactId: null, owners: people(row.assignedUserId) };
    }
    case "reminders_late": {
      // Varios atrasados de la misma persona viajan en un solo aviso; `id` es la persona.
      const r = schema.reminder;
      const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(r)
        .where(scoped(r.organizationId, organizationId, eq(r.assignedUserId, id), eq(r.active, true), isNotNull(r.pendingAt))).limit(1);
      return row?.total ? { label: `tienes ${row.total} por atender`, detail: "Se juntaron mientras el CRM no estuvo disponible.", href: "/recordatorios", contactId: null, owners: [id] } : null;
    }
    case "social_post": {
      const p = schema.socialPost;
      const [row] = await db.select().from(p).where(scoped(p.organizationId, organizationId, eq(p.id, id))).limit(1);
      const error = row?.facebookStatus === "failed" ? row.facebookError : row?.instagramStatus === "failed" ? row.instagramError : null;
      return row && error ? { label: row.body.split("\n")[0]!.slice(0, 80) || "sin texto", detail: error, href: "/publicaciones", contactId: null, owners: people(row.createdBy) } : null;
    }
    case "provider":
      return { label: id in PROVIDERS ? providerDefinition(id as ProviderId).label : id, href: "/settings/servicios", contactId: null, owners: [], adminOnly: true };
    case "backup":
      return { label: "", href: "/settings/performance", contactId: null, owners: [], adminOnly: true };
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
  "saas.due_soon": "Está por vencer",
  "saas.overdue": "Venció",
  "supply.low": "Se está terminando",
  "supply.out": "Se terminó",
  "production.created": "Elaboración registrada",
  "branch.product_out": "Agotado en sucursal",
  "offer.created": "Oferta nueva",
  "contact.customer": "Cliente nuevo",
  "contact.birthday": "Cumpleaños de",
  "email.received": "Correo nuevo",
  "comment.created": "Comentario nuevo",
  "review.created": "Reseña nueva",
  "contract.created": "Contrato guardado",
  "charge.due_soon": "Cobro por vencer",
  "debt.due_soon": "Pago próximo",
  "rent.ending": "Renta por terminar",
  "task.completed": "Tarea terminada",
  "project.due_soon": "Entrega próxima",
  "survey.answered": "Encuesta contestada",
  "project.client_note": "Nota del cliente",
  "team.login": "Entró al CRM",
  "backup.failed": "Falló un respaldo",
  "contact.assigned": "Te asignaron a",
  "contact.request": "Pidió atención",
  "contact.at_risk": "Cliente en riesgo",
  "lead.created": "Prospecto nuevo",
  "lead.priority_changed": "Cambió la prioridad",
  "lead.amount_changed": "Cambió el monto",
  "lead.stage_changed": "Cambió de etapa",
  "lead.won": "Prospecto ganado",
  "lead.lost": "Prospecto perdido",
  "lead.stale": "Sin seguimiento",
  "advisor.applied": "Quiere ser asesor",
  "property.submitted": "Propiedad por aprobar",
  "conversation.message": "Mensaje nuevo de",
  "quote.created": "Cotización nueva",
  "project.finished": "Proyecto terminado",
  "conversion.synced": "Meta recibió la conversión de",
  "conversion.failed": "Meta no aceptó la conversión de",
  "quote.sent": "Cotización enviada",
  "quote.expired": "Cotización vencida",
  "task.due_soon": "Tarea por vencer",
  "project.late": "Proyecto atrasado",
  "booking.soon": "Cita próxima",
  "campaign.finished": "Terminó el envío",
  "campaign.failed": "Envío con errores",
  "post.failed": "No salió la publicación",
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
  "reminder.due": "Recordatorio",
  "project.created": "Proyecto nuevo",
  "project.stage_changed": "Proyecto en otra etapa",
  "booking.created": "Cita nueva",
  "booking.updated": "Cita modificada",
  "booking.unresolved": "¿Se hizo la cita?",
  "task.unresolved": "¿Se hizo la tarea?",
  "automation.failed": "Falló una automatización",
  "ai.failed": "La IA no pudo responder",
  "connection.failed": "Falló la conexión",
  "webhook.failed": "Webhooks con fallos",
  "system.error": "Error interno",
  "provider.down": "Servicio externo sin respuesta",
  "provider.recovered": "Servicio externo recuperado",
  "system.worker_stopped": "Tarea interna detenida",
};

export function composeTitle(type: EventType, subject: Subject): string {
  return (subject.label ? `${TITLES[type]}: ${subject.label}` : TITLES[type]).slice(0, 200);
}

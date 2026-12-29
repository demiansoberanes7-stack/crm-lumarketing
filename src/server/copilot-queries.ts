import { and, asc, desc, eq, isNull, ne, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { chatJson } from "@/lib/ai";
import { COPILOT_ENTITIES, copilotPlanSchema, wantsData, type CopilotEntity, type CopilotQuery } from "@/lib/copilot-query";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { zonedDateInput } from "@/lib/dates";
import { getBusinessSettings } from "@/server/business-settings";
import { mine } from "@/server/auth/advisor-scope";

/**
 * Cifras exactas para el Copiloto. El modelo solo elige de una lista cerrada qué
 * contar; el SQL, los permisos y el negocio los pone el servidor. Así un «¿cuánto
 * cobré en marzo?» no depende de que el dato quepa entre los últimos diez.
 */
type Entity = {
  table: PgTable; org: PgColumn; date: PgColumn; label: SQL; contact?: PgColumn; person?: PgColumn; status?: PgColumn;
  amount?: SQL; currency?: PgColumn; where?: SQL; /** Lo que ve un asesor; sin esto, nada. */ own?: (userId: string) => SQL;
};

const entities = (): Record<CopilotEntity, Entity> => {
  const { contact, quote, payment, expense, charge, booking, projectTask, project } = schema;
  return {
    clientes: { table: contact, org: contact.organizationId, date: contact.createdAt, label: sql`${contact.name}`, contact: contact.id, person: contact.assignedUserId, status: contact.customerStatus, where: isNull(contact.archivedAt), own: mine.contact },
    cotizaciones: { table: quote, org: quote.organizationId, date: quote.createdAt, label: sql`${quote.quoteNumber}`, contact: quote.contactId, person: quote.createdBy, status: quote.status, amount: sql`${quote.total}`, currency: quote.currency, where: isNull(quote.archivedAt), own: mine.quote },
    pagos: { table: payment, org: payment.organizationId, date: payment.fecha, label: sql`${payment.metodo}`, contact: payment.contactId, person: payment.createdBy, amount: sql`${payment.monto}`, currency: payment.currency },
    gastos: { table: expense, org: expense.organizationId, date: expense.fecha, label: sql`${expense.descripcion}`, person: expense.createdBy, status: expense.categoria, amount: sql`${expense.monto}`, currency: expense.currency },
    por_cobrar: { table: charge, org: charge.organizationId, date: charge.dueDate, label: sql`${charge.concept}`, contact: charge.contactId, status: charge.status, amount: sql`(${charge.totalAmount} - ${charge.paidAmount})`, currency: charge.currency, where: and(ne(charge.status, "cancelado"), sql`${charge.totalAmount} > ${charge.paidAmount}`)! },
    citas: { table: booking, org: booking.organizationId, date: booking.scheduledAt, label: sql`coalesce(${booking.title}, 'Cita')`, contact: booking.contactId, person: booking.userId, status: booking.status, where: eq(booking.isTest, false), own: mine.booking },
    tareas: { table: projectTask, org: projectTask.organizationId, date: projectTask.dueDate, label: sql`${projectTask.title}`, contact: projectTask.contactId, person: projectTask.assigneeId, status: projectTask.estado, where: isNull(projectTask.archivedAt), own: mine.task },
    proyectos: { table: project, org: project.organizationId, date: project.createdAt, label: sql`${project.name}`, contact: project.contactId, person: project.assignedUserId, status: project.status, where: isNull(project.archivedAt), own: mine.project },
  };
};

const money = (cents: number, currency: string) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
const plain = (column: unknown) => sql`translate(lower(${column}), 'áéíóúüñ', 'aeiouun')`;
const like = (text: string) => `%${text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\\%_]/g, "\\$&")}%`;

export async function runCopilotQuery(organizationId: string, advisorId: string | null, query: CopilotQuery, timezone: string): Promise<string> {
  const definition = COPILOT_ENTITIES[query.de];
  const entity = entities()[query.de];
  if (advisorId && !entity.own) return `${definition.label}: esta persona no tiene permiso para consultarlo.`;
  const db = getDb();
  // Los días son los del negocio, no los de Londres.
  const localDay = sql`(${entity.date} at time zone 'UTC' at time zone ${timezone})::date`;
  const person = entity.person ? sql`(select u.name from "user" u where u.id = ${entity.person})` : null;
  const client = entity.contact ? sql`(select c.name from contact c where c.id = ${entity.contact} and c.organization_id = ${organizationId})` : null;
  const ignored: string[] = [];
  if (query.estado && !entity.status) ignored.push("estado");
  if (query.persona && !person) ignored.push("persona");
  if (query.cliente && !client) ignored.push("cliente");
  const where = scoped(entity.org, organizationId, and(
    entity.where,
    advisorId ? entity.own!(advisorId) : undefined,
    query.desde ? sql`${localDay} >= ${query.desde}::date` : undefined,
    query.hasta ? sql`${localDay} <= ${query.hasta}::date` : undefined,
    query.estado && entity.status ? sql`${plain(entity.status)} = ${like(query.estado).slice(1, -1)}` : undefined,
    query.persona && person ? sql`${plain(person)} like ${like(query.persona)}` : undefined,
    query.cliente && client ? sql`${plain(client)} like ${like(query.cliente)}` : undefined
  ));
  const currency = entity.currency ? sql<string>`${entity.currency}` : sql<string>`'MXN'`;
  const by = query.agrupar === "mes" ? sql<string>`to_char(${localDay}, 'YYYY-MM')` : query.agrupar === "persona" && person ? sql<string>`${person}` : query.agrupar === "estado" && entity.status ? sql<string>`${entity.status}` : null;
  const total = sql<number>`count(*)`.mapWith(Number);
  const amount = entity.amount ? sql<number>`coalesce(sum(${entity.amount}), 0)`.mapWith(Number) : sql<number>`0`.mapWith(Number);
  const [totals, groups, rows] = await Promise.all([
    db.select({ currency, total, amount }).from(entity.table).where(where).groupBy(sql`1`),
    by ? db.select({ key: by, currency, total, amount }).from(entity.table).where(where).groupBy(sql`1`, sql`2`).orderBy(sql`1`).limit(60) : [],
    query.detalle ? db.select({ label: sql<string>`${entity.label}`, client: client ? sql<string | null>`${client}` : sql<null>`null`, day: sql<string | null>`${localDay}::text`, status: entity.status ? sql<string | null>`${entity.status}` : sql<null>`null`, currency, amount: entity.amount ? sql<number>`${entity.amount}`.mapWith(Number) : sql<number>`0`.mapWith(Number) })
      .from(entity.table).where(where).orderBy(query.de === "tareas" || query.de === "por_cobrar" || query.de === "citas" ? asc(entity.date) : desc(entity.date)).limit(25) : [],
  ]);
  const count = totals.reduce((sum, row) => sum + row.total, 0);
  const value = (list: { currency: string; amount: number }[]) => (entity.amount ? ` · ${list.map((row) => money(row.amount, row.currency)).join(" y ") || money(0, "MXN")}` : "");
  const filters = [query.desde && `desde ${query.desde}`, query.hasta && `hasta ${query.hasta}`, query.estado && entity.status && `estado ${query.estado}`, query.persona && person && `persona ${query.persona}`, query.cliente && client && `cliente ${query.cliente}`].filter(Boolean).join(", ");
  return [
    `${definition.label} (${filters || "todo el historial"}; se cuenta por ${definition.date}): ${count}${value(totals)}`,
    ...(ignored.length ? [`Aviso: no se pudo filtrar por ${ignored.join(" ni ")}; la cifra es del total.`] : []),
    ...groups.map((row) => `  ${row.key ?? "sin dato"}: ${row.total}${value([row])}`),
    ...rows.map((row) => `  - ${[row.label, row.client, row.day, row.status, entity.amount ? money(row.amount, row.currency) : null].filter(Boolean).join(" · ").slice(0, 300)}`),
    ...(query.detalle && count > rows.length ? [`  (se muestran ${rows.length} de ${count})`] : []),
  ].join("\n");
}

/** Pide al modelo qué consultar y devuelve los resultados; vacío si no hizo falta o falló. */
export async function exactAnswers(organizationId: string, advisorId: string | null, question: string): Promise<string> {
  if (!wantsData(question)) return "";
  const { timezone } = await getBusinessSettings(organizationId);
  const today = zonedDateInput(new Date(), timezone);
  const system = [
    "Eliges qué consultas exactas responden la pregunta sobre un CRM. No respondes la pregunta.",
    `Hoy es ${today}. Las semanas empiezan en lunes.`,
    `"de" es uno de: ${Object.entries(COPILOT_ENTITIES).map(([key, item]) => `${key} (${item.label}, por ${item.date})`).join("; ")}.`,
    'Campos opcionales: "desde" y "hasta" (AAAA-MM-DD, incluidos), "estado", "persona" (del equipo), "cliente", "agrupar" (estado, persona o mes), "detalle" (true para listar).',
    "Estados de cotizaciones: draft, sent, accepted, rejected. De citas: agendada, realizada, concluida (se cerró sin hacerse porque ya no hacía falta), no_show (no se realizó), cancelada. De tareas: no_empezado, pendiente, terminado.",
    "Para comparar dos periodos, pide dos consultas. Si no hace falta ninguna, devuelve la lista vacía. Máximo 4.",
    'Devuelve solo JSON: {"consultas":[{"de":"pagos","desde":"2026-01-01","hasta":"2026-01-31"}]}',
  ].join("\n");
  const plan = await chatJson(copilotPlanSchema, [{ role: "system", content: system }, { role: "user", content: question }], { timeoutMs: 15_000, organizationId, source: "copiloto", quick: true });
  if (!plan.ok) return "";
  const results = await Promise.all(plan.data.map((query) => runCopilotQuery(organizationId, advisorId, query, timezone).catch(() => null)));
  return results.filter(Boolean).join("\n");
}

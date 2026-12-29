import { zonedDateInput } from "@/lib/dates";
import { addDaysISO, dayIsoInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import type { schema } from "@/lib/db";

export type DashboardInput = {
  projects: (typeof schema.project.$inferSelect)[];
  stages: (typeof schema.projectStage.$inferSelect)[];
  stageEvents: (typeof schema.projectStageEvent.$inferSelect)[];
  tasks: (typeof schema.projectTask.$inferSelect)[];
  quotes: (typeof schema.quote.$inferSelect)[];
  charges: (typeof schema.charge.$inferSelect)[];
  payments: (typeof schema.payment.$inferSelect)[];
  expenses: (typeof schema.expense.$inferSelect)[];
  conversations: (typeof schema.conversation.$inferSelect)[];
  contacts: (typeof schema.contact.$inferSelect)[];
  propertyOffers?: (typeof schema.propertyOffer.$inferSelect)[];
  members: { id: string; name: string }[];
  timezone?: string;
};

export type AttentionMetrics = {
  waitingCount: number;
  oldestWaitingMinutes: number | null;
  medianFirstReplyMinutes: number | null;
  repliedWithin15Rate: number | null;
  repliedWithin15Count: number;
  matureResponseCount: number;
  incomingByHour: { name: number; count: number }[];
  aiReplyRate: number | null;
  aiReplies: number;
  outboundReplies: number;
};
export type LeadAttentionSalesMetrics = {
  appointments: { leads: number; withBooking: number; rate: number | null };
  lossReasons: { name: string; count: number }[];
  avgDaysByStage: { name: string; avg_days: number; records: number; approximate_records: number }[];
};
const DAY = 86400000;
/** Días completos del calendario del negocio (`timezone`), hoy incluido. */
export function dashboardRange(period: string, now = new Date(), timezone = "UTC") {
  // Fechas elegidas: «2026-01-01_2026-01-31», con los dos días completos.
  const custom = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(period);
  if (custom) {
    const start = zonedWallClockToUtc(custom[1]!, "00:00", timezone) ?? new Date(`${custom[1]}T00:00:00Z`);
    const end = zonedWallClockToUtc(addDaysISO(custom[2]!, 1), "00:00", timezone) ?? new Date(`${addDaysISO(custom[2]!, 1)}T00:00:00Z`);
    return { from: start, to: new Date(Math.min(end.getTime() - 1, now.getTime())), label: `Del ${custom[1]} al ${custom[2]}` };
  }
  const days = ({ "7d": 7, "30d": 30, "90d": 90, "1y": 365 } as Record<string, number>)[period] ?? 30;
  const firstDay = addDaysISO(dayIsoInTz(now, timezone), 1 - days);
  const from = zonedWallClockToUtc(firstDay, "00:00", timezone) ?? new Date(`${firstDay}T00:00:00Z`);
  return { from, to: now, label: `Últimos ${days} días` };
}
export function weekKey(d: Date) {
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  return start.toISOString().slice(0, 10);
}
const percent = (n: number, d: number): number | null => d > 0 ? n / d * 100 : null;
const sum = <T>(rows: T[], amount: (row: T) => number) => rows.reduce((total, row) => total + amount(row), 0);
function groups<T>(rows: T[], key: (row: T) => string, value: (row: T) => number = () => 1) {
  const result = new Map<string, number>();
  for (const row of rows) result.set(key(row), (result.get(key(row)) ?? 0) + value(row));
  return [...result].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}
const counts = <T>(rows: T[], key: (row: T) => string) => groups(rows, key).map(({ name, amount }) => ({ name, count: amount }));

export function buildDashboard(input: DashboardInput, period: string, now = new Date()) {
  const { from, to, label } = dashboardRange(period, now);
  const within = (date: Date) => date >= from && date <= to;
  // El día que vence una cuenta se guarda al mediodía UTC (`T12:00:00Z`), así que
  // su fecha `YYYY-MM-DD` es la que escribió el dueño. «Hoy» tiene que compararse
  // en el calendario del negocio: con el día UTC una cuenta vencía 6 horas antes,
  // a las 18:00 de la Ciudad de México del propio día de vencimiento.
  const today = zonedDateInput(to, input.timezone);
  const dueBeforeToday = (date: Date | null) => date !== null && date.toISOString().slice(0, 10) < today;
  const allProjects = input.projects.filter((p) => p.createdAt <= to);
  const currentProjects = allProjects.filter((p) => !p.archivedAt);
  const activeProjects = currentProjects.filter((p) => p.estado === "activo");
  const projectIds = new Set(currentProjects.map((p) => p.id));
  const completed = currentProjects.filter((p) => p.estado === "cerrado").length;
  const names = new Map(input.members.map((m) => [m.id, m.name]));
  const stages = new Map(input.stages.map((s) => [s.id, s.name]));
  const durations = new Map<string, { total: number; count: number }>();
  const lastEvent = new Map<string, { at: Date; stage: string | null }>();
  for (const event of [...input.stageEvents].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const project = allProjects.find((p) => p.id === event.projectId);
    if (!project || event.createdAt > to) continue;
    const previous = lastEvent.get(event.projectId);
    const enteredAt = previous?.at ?? project.createdAt;
    const stageId = event.fromStageId ?? previous?.stage;
    // A completed stay belongs to the stage LEFT, never the stage entered.
    if (within(event.createdAt) && stageId && event.fromStageId !== event.toStageId && event.createdAt >= enteredAt) {
      const name = stages.get(stageId) ?? event.fromStageName ?? "Etapa eliminada";
      const value = durations.get(name) ?? { total: 0, count: 0 };
      value.total += (event.createdAt.getTime() - enteredAt.getTime()) / DAY;
      value.count++;
      durations.set(name, value);
    }
    if (!previous || event.fromStageId !== event.toStageId) lastEvent.set(event.projectId, { at: event.createdAt, stage: event.toStageId });
  }
  const projects = {
    total: currentProjects.length, active: activeProjects.length, archived: allProjects.length - currentProjects.length,
    completed, completionRate: percent(completed, currentProjects.length) ?? 0,
    avgAdvance: activeProjects.length ? sum(activeProjects, (p) => p.avance) / activeProjects.length : 0,
    highRisk: activeProjects.filter((p) => p.riesgo === "alto").length,
    projectsByStage: counts(activeProjects, (p) => stages.get(p.stageId ?? "") ?? "Sin etapa"),
    projectsByAssignee: counts(activeProjects, (p) => names.get(p.assignedUserId ?? "") ?? "Sin asignar"),
    avgTimeByStage: [...durations].map(([stage, value]) => ({ stage, avgDays: value.total / value.count })),
  };
  const allTasks = input.tasks.filter((t) =>
    t.createdAt <= to &&
    !t.archivedAt &&
    (t.projectId === null || projectIds.has(t.projectId))
  );
  const openTasks = allTasks.filter((t) => t.estado !== "terminado");
  const weekStart = new Date(`${weekKey(to)}T00:00:00Z`);
  const soonEnd = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()) + 7 * DAY);
  const tasks = {
    total: allTasks.length, completed: allTasks.length - openTasks.length,
    pending: openTasks.filter((t) => t.estado === "pendiente").length,
    notStarted: openTasks.filter((t) => t.estado === "no_empezado").length,
    completedThisWeek: allTasks.filter((t) => t.estado === "terminado" && t.updatedAt >= weekStart && t.updatedAt <= to).length,
    pendingDueSoon: openTasks.filter((t) => t.dueDate && !dueBeforeToday(t.dueDate) && t.dueDate < soonEnd).length,
    overdue: openTasks.filter((t) => dueBeforeToday(t.dueDate)).length,
    unassigned: openTasks.filter((t) => !t.assigneeId).length,
    byPriority: counts(openTasks, (t) => ({ alta: "Alta", media: "Media", baja: "Baja" } as Record<string, string>)[t.priority ?? ""] ?? "Sin prioridad"),
  };
  const quoteById = new Map(input.quotes.map((q) => [q.id, q]));
  const mxnQuote = (quoteId: string | null) => !quoteId || !quoteById.has(quoteId) || quoteById.get(quoteId)!.currency === "MXN";
  const cohort = input.quotes.filter((q) => within(q.createdAt) && !q.archivedAt);
  const periodQuotes = cohort.filter((q) => q.currency === "MXN");
  const submitted = (q: typeof schema.quote.$inferSelect) => ["sent", "accepted", "rejected", "expired"].includes(q.status);
  const sent = periodQuotes.filter(submitted);
  const approved = periodQuotes.filter((q) => q.status === "accepted");
  const openQuotes = input.quotes.filter((q) =>
    q.createdAt <= to && !q.archivedAt && q.currency === "MXN" &&
    ["draft", "sent"].includes(q.status) && (!q.validUntil || !dueBeforeToday(q.validUntil))
  );
  const months: string[] = [];
  for (const date = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1)); date <= to; date.setUTCMonth(date.getUTCMonth() + 1)) months.push(date.toISOString().slice(0, 7));
  const month = (date: Date) => date.toISOString().slice(0, 7);
  const quotes = {
    total: periodQuotes.length, sent: sent.length, approved: approved.length, approvalRate: percent(approved.length, sent.length),
    avgTicket: approved.length ? sum(approved, (q) => q.total) / approved.length : 0,
    pipelineValue: sum(openQuotes, (q) => q.total),
    avgDiscount: approved.length ? sum(approved, (q) => q.discountAmount) / approved.length : 0,
    byMonth: months.map((m) => ({ month: m, sent: sent.filter((q) => month(q.createdAt) === m).length, approved: approved.filter((q) => month(q.createdAt) === m).length })),
    byChannel: counts(sent, (q) => q.sendChannel ?? "Sin canal"), excludedCurrency: cohort.length - periodQuotes.length,
  };
  const futurePaid = new Map<string, number>();
  for (const p of input.payments) if (p.chargeId && p.fecha > to) futurePaid.set(p.chargeId, (futurePaid.get(p.chargeId) ?? 0) + p.monto);
  const balance = (c: typeof schema.charge.$inferSelect) => Math.max(0, c.totalAmount - c.paidAmount + (futurePaid.get(c.id) ?? 0));
  const charges = input.charges.filter((c) => c.createdAt <= to && mxnQuote(c.quoteId) && balance(c) > 0 && c.status !== "cancelado");
  const overdue = charges.filter((c) => dueBeforeToday(c.dueDate));
  const totalPending = sum(charges, balance), overdueAmount = sum(overdue, balance);
  const buckets: Record<string, number> = { "1-30": 0, "31-60": 0, "61-90": 0, "91+": 0 };
  for (const charge of overdue) {
    const days = Math.round((Date.parse(today) - Date.parse(charge.dueDate!.toISOString().slice(0, 10))) / DAY);
    const bucket = days <= 30 ? "1-30" : days <= 60 ? "31-60" : days <= 90 ? "61-90" : "91+";
    buckets[bucket]! += balance(charge);
  }
  const receivables = { totalPending, overdueCount: overdue.length, overdueAmount, overdueRate: percent(overdueAmount, totalPending), aging: Object.entries(buckets).map(([bucket, amount]) => ({ bucket, amount })), topDebtors: [...charges].sort((a, b) => balance(b) - balance(a)).slice(0, 10).map((c) => ({ id: c.id, concept: c.concept, amount: balance(c) })) };
  const chargeById = new Map(input.charges.map((c) => [c.id, c]));
  const payments = input.payments.filter((p) => within(p.fecha) && mxnQuote(chargeById.get(p.chargeId ?? "")?.quoteId ?? null));
  const expenses = input.expenses.filter((e) => within(e.fecha));
  const grossIncome = sum(payments, (p) => p.monto), expenseTotal = sum(expenses, (e) => e.monto);
  const withReceipt = payments.filter((p) => p.comprobanteUrl?.trim()).length;
  const paymentsData = { grossIncome, count: payments.length, avgTicket: payments.length ? grossIncome / payments.length : 0, withReceipt, withReceiptRate: percent(withReceipt, payments.length) ?? 0, byMethod: groups(payments, (p) => p.metodo, (p) => p.monto), byMonth: months.map((m) => ({ month: m, amount: sum(payments.filter((p) => month(p.fecha) === m), (p) => p.monto) })) };
  const expensesData = { total: expenseTotal, expenseVsIncome: percent(expenseTotal, grossIncome), byCategory: groups(expenses, (e) => e.categoria, (e) => e.monto), bySupplier: groups(expenses, (e) => e.proveedor?.trim() || "Sin proveedor", (e) => e.monto).slice(0, 10), byMonth: months.map((m) => ({ month: m, amount: sum(expenses.filter((e) => month(e.fecha) === m), (e) => e.monto) })) };
  const weeks: string[] = [];
  for (let date = new Date(`${weekKey(from)}T00:00:00Z`); date <= to; date = new Date(date.getTime() + 7 * DAY)) weeks.push(weekKey(date));
  const profitability = {
    netIncome: grossIncome - expenseTotal, margin: percent(grossIncome - expenseTotal, grossIncome),
    incomeVsExpenses: months.map((m, i) => ({ month: m, income: paymentsData.byMonth[i]!.amount, expense: expensesData.byMonth[i]!.amount })),
    weeklyCashFlow: weeks.map((week) => { const income = sum(payments.filter((p) => weekKey(p.fecha) === week), (p) => p.monto), expense = sum(expenses.filter((e) => weekKey(e.fecha) === week), (e) => e.monto); return { week, income, expense, net: income - expense }; }),
  };
  const conversations = input.conversations.filter((c) => !c.isTest && c.lastMessageAt && within(c.lastMessageAt));
  const contacts = input.contacts.filter(
    (c) => !c.archivedAt && c.customerSince != null && c.customerSince <= to
  );
  const prospectsNewThisPeriod = input.contacts.filter(
    (c) => !c.archivedAt && c.customerSince == null && within(c.createdAt)
  ).length;
  const contactIds = new Set(contacts.map((c) => c.id));
  const activeContactIds = new Set(activeProjects.filter((p) => p.contactId && contactIds.has(p.contactId)).map((p) => p.contactId));
  const offerRows = (input.propertyOffers ?? []).filter((offer) => offer.createdAt <= to);
  const negotiatingOffers = offerRows.filter((offer) => offer.status === "negociacion");
  const offers = {
    total: offerRows.length,
    negotiating: negotiatingOffers.length,
    accepted: offerRows.filter((offer) => offer.status === "aceptada").length,
    rejected: offerRows.filter((offer) => offer.status === "rechazada").length,
    currentValue: sum(negotiatingOffers.filter((offer) => offer.currency === "MXN"), (offer) => offer.currentAmountCents),
    excludedCurrency: negotiatingOffers.filter((offer) => offer.currency !== "MXN").length,
  };
  return {
    period: label, range: { from: from.toISOString(), to: to.toISOString(), timezone: "UTC" }, currency: "MXN",
    projects, tasks, quotes, receivables, payments: paymentsData, expenses: expensesData, profitability,
    inbox: {
      active: conversations.length,
      unreadCount: input.conversations
        .filter((conversation) => !conversation.isTest)
        .reduce((total, conversation) => total + (conversation.unreadCount ?? 0), 0),
      byChannel: counts(conversations, (c) => c.channel),
    },
    attention: {
      waitingCount: 0, oldestWaitingMinutes: null as number | null, medianFirstReplyMinutes: null as number | null,
      repliedWithin15Rate: null as number | null, repliedWithin15Count: 0, matureResponseCount: 0,
      incomingByHour: [], aiReplyRate: null as number | null, aiReplies: 0, outboundReplies: 0,
    } satisfies AttentionMetrics,
    leadFollowup: { openLeads: 0, untouched7Days: 0 },
    leadAttentionSales: {
      appointments: { leads: 0, withBooking: 0, rate: null as number | null },
      lossReasons: [], avgDaysByStage: [],
    } satisfies LeadAttentionSalesMetrics,
    pipelineSummary: { total: 0, active: 0, won: 0 },
    bucket: (period === "1y" ? "month" : period === "90d" ? "week" : "day") as "day" | "week" | "month",
    stageStream: [] as { bucket: string; stage: string; count: number }[],
    stagesNow: [] as { name: string; kind: string; count: number }[],
    leadTrend: [] as { bucket: string; prospects: number; appointments: number; won: number }[],
    bookingsByStatus: [] as { name: string; count: number }[],
    byAdvisor: [] as { id: string | null; name: string; prospects: number; active: number; appointments: number; won: number }[],
    customerSources: [] as { name: string; count: number }[],
    googleBusiness: { locations: 0, reviews: 0, averageRating: null as number | null, newReviews: 0, unansweredReviews: 0 },
    email: { accounts: 0, unread: 0, received: 0, sent: 0 },
    intel: { activeTerms: 0 },
      contacts: { total: contacts.length, active: activeContactIds.size, newThisPeriod: contacts.filter((c) => c.customerSince && within(c.customerSince)).length, prospectsNewThisPeriod, activityRate: percent(activeContactIds.size, contacts.length), bySource: counts(contacts, (c) => c.source ?? "directo") },
    offers,
    gantt: { projects: [] as { id: string; name: string; progress: number; startDate: string; endDate: string | null; status: string; risk: string | null }[], tasks: [] as { id: string; title: string; status: string; priority: string | null; startDate: string; endDate: string | null }[] },
    ads: {
      attributedLeads: 0, attributedConversations: 0, convertedFromAds: 0,
      conversions: { sent: 0, pending: 0, failed: 0 },
    },
    velocity: { closedThisPeriod: 0, avgDaysToClose: 0, fastestCloseDays: 0, slowestCloseDays: 0 },
    margin: { serviceCostTotal: 0, contribution: 0, contributionPct: null as number | null, byService: [] as { name: string; amount: number }[] },
    funnels: {
      commercial: [] as { stage: string; value: number }[],
      channel: [] as { stage: string; value: number }[],
      byChannel: [] as { name: string; count: number }[],
    },
    health: {
      errors24h: { automations: 0, webhooks: 0, capi: 0, messages: 0, total: 0 },
    },
  };
}
export type DashboardData = ReturnType<typeof buildDashboard>;

import { and, count, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { dashboardRange } from "@/server/dashboard/metrics";
import {
  available,
  unavailable,
  averageTicket,
  conversionRate,
  winRate,
  type MetricValue,
} from "@/server/metrics/compute";
import { normalizeLossReason, LOSS_REASON_KEY_LABELS } from "@/lib/loss-reason";

export type CommercialFilters = {
  period: string;
  /** Canal de adquisición (id de acquisition_channel); vacío = todos. */
  channelId?: string | null;
};

const num = (value: number): MetricValue => available(value);
const maybe = (value: number | null): MetricValue =>
  value == null ? unavailable("no_data") : available(value);

const n = (value: unknown): number => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
};

type Row = Record<string, unknown>;

/**
 * Métricas comerciales del CRM inmobiliario. El agregador solo lee datos
 * conservados: oportunidades, cambios de etapa, cotizaciones, pagos, gastos,
 * mensajes y contactos. No depende de Ads, GA4, campañas, marketplace ni
 * costos de prestación heredados.
 */
export async function queryCommercial(
  orgId: string,
  filters: CommercialFilters
) {
  const db = getDb();
  const { from, to, label } = dashboardRange(filters.period);
  const orgScope = (organizationColumn: PgColumn) =>
    scoped(organizationColumn, orgId);
  const channelId = filters.channelId?.trim() || null;
  const channelContacts = (id: string) =>
    db
      .select({ id: schema.contact.id })
      .from(schema.contact)
      .where(
        and(
          orgScope(schema.contact.organizationId),
          eq(schema.contact.acquisitionChannelId, id)
        )
      );
  const byChannel = (contactColumn: PgColumn) =>
    channelId ? inArray(contactColumn, channelContacts(channelId)) : undefined;

  const [
    createdRow,
    qualifiedRow,
    wonRow,
    lostRow,
    quotesSentRow,
    quotesApprovedRow,
    paymentsRow,
    expensesRow,
    contactsRow,
    withChannelRow,
    lossRows,
  ] = await Promise.all([
    db
      .select({ value: count() })
      .from(schema.leadStageEvent)
      .where(
        and(
          orgScope(schema.leadStageEvent.organizationId),
          byChannel(schema.leadStageEvent.contactId),
          isNull(schema.leadStageEvent.fromStageId),
          gte(schema.leadStageEvent.occurredAt, from),
          lte(schema.leadStageEvent.occurredAt, to)
        )
      ),
    db
      .select({ value: sql<number>`count(distinct ${schema.leadStageEvent.leadId})` })
      .from(schema.leadStageEvent)
      .where(
        and(
          orgScope(schema.leadStageEvent.organizationId),
          byChannel(schema.leadStageEvent.contactId),
          eq(schema.leadStageEvent.toStageKind, "qualified"),
          gte(schema.leadStageEvent.occurredAt, from),
          lte(schema.leadStageEvent.occurredAt, to)
        )
      ),
    db
      .select({ value: count() })
      .from(schema.leadStageEvent)
      .where(
        and(
          orgScope(schema.leadStageEvent.organizationId),
          byChannel(schema.leadStageEvent.contactId),
          eq(schema.leadStageEvent.toStageKind, "won"),
          gte(schema.leadStageEvent.occurredAt, from),
          lte(schema.leadStageEvent.occurredAt, to)
        )
      ),
    db
      .select({ value: count() })
      .from(schema.leadStageEvent)
      .where(
        and(
          orgScope(schema.leadStageEvent.organizationId),
          byChannel(schema.leadStageEvent.contactId),
          eq(schema.leadStageEvent.toStageKind, "lost"),
          gte(schema.leadStageEvent.occurredAt, from),
          lte(schema.leadStageEvent.occurredAt, to)
        )
      ),
    db
      .select({ value: count() })
      .from(schema.quote)
      .where(
        and(
          orgScope(schema.quote.organizationId),
          byChannel(schema.quote.contactId),
          inArray(schema.quote.status, ["sent", "accepted", "rejected", "expired"]),
          gte(schema.quote.createdAt, from),
          lte(schema.quote.createdAt, to)
        )
      ),
    db
      .select({ value: count() })
      .from(schema.quote)
      .where(
        and(
          orgScope(schema.quote.organizationId),
          byChannel(schema.quote.contactId),
          eq(schema.quote.status, "accepted"),
          gte(schema.quote.createdAt, from),
          lte(schema.quote.createdAt, to)
        )
      ),
    db
      .select({
        total: sql<number>`coalesce(sum(${schema.payment.monto}), 0)`,
        cnt: count(),
      })
      .from(schema.payment)
      .where(
        and(
          orgScope(schema.payment.organizationId),
          byChannel(schema.payment.contactId),
          gte(schema.payment.fecha, from),
          lte(schema.payment.fecha, to)
        )
      ),
    db
      .select({ total: sql<number>`coalesce(sum(${schema.expense.monto}), 0)` })
      .from(schema.expense)
      .where(
        and(
          orgScope(schema.expense.organizationId),
          gte(schema.expense.fecha, from),
          lte(schema.expense.fecha, to)
        )
      ),
    db
      .select({ value: count() })
      .from(schema.contact)
      .where(
        and(
          orgScope(schema.contact.organizationId),
          isNull(schema.contact.archivedAt)
        )
      ),
    db
      .select({ value: count() })
      .from(schema.contact)
      .where(
        and(
          orgScope(schema.contact.organizationId),
          isNull(schema.contact.archivedAt),
          sql`${schema.contact.acquisitionChannelId} is not null`
        )
      ),
    db
      .select({ reason: schema.leadStageEvent.lossReason, cnt: count() })
      .from(schema.leadStageEvent)
      .where(
        and(
          orgScope(schema.leadStageEvent.organizationId),
          byChannel(schema.leadStageEvent.contactId),
          eq(schema.leadStageEvent.toStageKind, "lost"),
          gte(schema.leadStageEvent.occurredAt, from),
          lte(schema.leadStageEvent.occurredAt, to)
        )
      )
      .groupBy(schema.leadStageEvent.lossReason),
  ]);

  const newLeads = n(createdRow[0]?.value);
  const qualifiedLeads = n(qualifiedRow[0]?.value);
  const won = n(wonRow[0]?.value);
  const lost = n(lostRow[0]?.value);
  const quotesSent = n(quotesSentRow[0]?.value);
  const quotesApproved = n(quotesApprovedRow[0]?.value);
  const revenue = n(paymentsRow[0]?.total);
  const paymentCount = n(paymentsRow[0]?.cnt);
  const expenses = n(expensesRow[0]?.total);
  const totalContacts = n(contactsRow[0]?.value);
  const contactsWithChannel = n(withChannelRow[0]?.value);

  const messages = (await db
    .select({
      conversationId: schema.message.conversationId,
      direction: schema.message.direction,
      createdAt: schema.message.createdAt,
    })
    .from(schema.message)
    .where(
      and(
        orgScope(schema.message.organizationId),
        gte(schema.message.createdAt, from),
        lte(schema.message.createdAt, to),
        inArray(schema.message.direction, ["in", "out"])
      )
    )
    .orderBy(schema.message.conversationId, schema.message.createdAt)
    .limit(5000)) as Row[];

  const pendingInbound = new Map<string, Date>();
  const responseGapsHours: number[] = [];
  for (const message of messages) {
    const conversationId = message.conversationId as string | null;
    if (!conversationId) continue;
    if (message.direction === "in") {
      pendingInbound.set(conversationId, message.createdAt as Date);
    } else if (message.direction === "out") {
      const receivedAt = pendingInbound.get(conversationId);
      if (receivedAt) {
        responseGapsHours.push(
          ((message.createdAt as Date).getTime() - receivedAt.getTime()) /
            3_600_000
        );
        pendingInbound.delete(conversationId);
      }
    }
  }

  const lossByReason = new Map<string, number>();
  for (const row of lossRows) {
    const key = normalizeLossReason(row.reason as string | null);
    lossByReason.set(key, (lossByReason.get(key) ?? 0) + n(row.cnt));
  }
  const averageResponseHours = responseGapsHours.length
    ? responseGapsHours.reduce((sum, value) => sum + value, 0) /
      responseGapsHours.length
    : null;

  const lossReasons = [...lossByReason].map(([key, value]) => ({
    key,
    label: LOSS_REASON_KEY_LABELS[key as keyof typeof LOSS_REASON_KEY_LABELS] ?? key,
    value,
  }));

  return {
    period: label,
    range: { from: from.toISOString(), to: to.toISOString(), timezone: "UTC" },
    currency: "MXN",
    resumen: {
      revenue: num(revenue),
      netIncome: num(revenue - expenses),
      newLeads: num(newLeads),
      closedDeals: num(won),
      avgTicket: maybe(averageTicket(revenue, paymentCount)),
      winRate: maybe(winRate(won, lost)),
    },
    ventas: {
      closedDeals: num(won),
      lostDeals: num(lost),
      revenue: num(revenue),
      avgTicket: maybe(averageTicket(revenue, paymentCount)),
      winRate: maybe(winRate(won, lost)),
      quotesSent: num(quotesSent),
      quotesApproved: num(quotesApproved),
      quoteApprovalRate: maybe(conversionRate(quotesApproved, quotesSent)),
    },
    embudo: {
      stages: [
        { stage: "Prospectos", value: newLeads },
        { stage: "Calificados", value: qualifiedLeads },
        { stage: "Cotizados", value: quotesSent },
        { stage: "Ganados", value: won },
      ],
      leadToQualified: maybe(conversionRate(qualifiedLeads, newLeads)),
      qualifiedToQuote: maybe(conversionRate(quotesSent, qualifiedLeads)),
      leadToWon: maybe(conversionRate(won, newLeads)),
      leadToQuote: maybe(conversionRate(quotesSent, newLeads)),
      quoteToWon: maybe(conversionRate(won, quotesSent)),
      lossByReason: lossReasons,
    },
    operaciones: {
      responseTimeHours: maybe(averageResponseHours),
      activitiesLogged: num(responseGapsHours.length),
    },
    calidad: {
      contactsWithChannel: maybe(conversionRate(contactsWithChannel, totalContacts)),
      totalContacts: num(totalContacts),
      contactsWithChannelCount: num(contactsWithChannel),
    },
  } as const;
}

export type CommercialData = Awaited<ReturnType<typeof queryCommercial>>;

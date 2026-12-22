import { asc, count, desc, eq, gte, inArray, isNull, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { ConnectUserAuth } from "@/server/connect/user-auth";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Resumen del panel filtrado por el rol del usuario CRM (admin | advisor). */
export async function getConnectOverview(user: ConnectUserAuth): Promise<Record<string, unknown>> {
  const db = getDb();
  const org = user.organizationId;
  const advisor = user.scope === "advisor";
  const now = new Date();
  const dayStart = new Date(now.getTime() - DAY_MS);
  const periodStart = new Date(now.getTime() - 30 * DAY_MS);

  const assignedContactIds = advisor
    ? (await db
        .select({ id: schema.contact.id })
        .from(schema.contact)
        .where(
          scoped(
            schema.contact.organizationId,
            org,
            eq(schema.contact.assignedUserId, user.userId),
            isNull(schema.contact.archivedAt)
          )
        )).map((row) => row.id)
    : null;
  const assignedConversationIds = advisor && assignedContactIds && assignedContactIds.length > 0
    ? (await db
        .select({ id: schema.conversation.id })
        .from(schema.conversation)
        .where(
          scoped(
            schema.conversation.organizationId,
            org,
            inArray(schema.conversation.contactId, assignedContactIds)
          )
        )).map((row) => row.id)
    : [];

  const [
    newLeadsRows,
    appointmentRows,
    activityRows,
    taskRows,
    quoteRows,
    agentResponseRows,
    agentRows,
    lastAgentReplyRows,
    incomeRows,
    expenseRows,
  ] = await Promise.all([
    db.select({ count: count() }).from(schema.lead).innerJoin(
      schema.contact,
      eq(schema.contact.id, schema.lead.contactId)
    ).where(
      scoped(
        schema.lead.organizationId,
        org,
        gte(schema.lead.createdAt, periodStart),
        isNull(schema.lead.archivedAt),
        isNull(schema.contact.archivedAt),
        advisor ? eq(schema.contact.assignedUserId, user.userId) : undefined
      )
    ),
    db
      .select({
        id: schema.booking.id,
        title: schema.booking.title,
        status: schema.booking.status,
        scheduledAt: schema.booking.scheduledAt,
        location: schema.booking.location,
        notes: schema.booking.notes,
        userId: schema.booking.userId,
        contactName: schema.contact.name,
      })
      .from(schema.booking)
      .leftJoin(schema.contact, eq(schema.contact.id, schema.booking.contactId))
      .where(
        scoped(
          schema.booking.organizationId,
          org,
          gte(schema.booking.scheduledAt, now),
          eq(schema.booking.status, "agendada"),
          eq(schema.booking.isTest, false),
          advisor ? eq(schema.booking.userId, user.userId) : undefined
        )
      )
      .orderBy(asc(schema.booking.scheduledAt))
      .limit(20),
    db
      .select({
        id: schema.leadStageEvent.id,
        toStageName: schema.leadStageEvent.toStageName,
        fromStageName: schema.leadStageEvent.fromStageName,
        occurredAt: schema.leadStageEvent.occurredAt,
        actorUserId: schema.leadStageEvent.actorUserId,
      })
      .from(schema.leadStageEvent)
      .where(
        scoped(
          schema.leadStageEvent.organizationId,
          org,
          gte(schema.leadStageEvent.occurredAt, periodStart),
          advisor ? inArray(schema.leadStageEvent.contactId, assignedContactIds ?? []) : undefined
        )
      )
      .orderBy(desc(schema.leadStageEvent.occurredAt))
      .limit(20),
    db
      .select({
        id: schema.projectTask.id,
        title: schema.projectTask.title,
        estado: schema.projectTask.estado,
        priority: schema.projectTask.priority,
        dueDate: schema.projectTask.dueDate,
        assigneeId: schema.projectTask.assigneeId,
      })
      .from(schema.projectTask)
      .where(
        scoped(
          schema.projectTask.organizationId,
          org,
          ne(schema.projectTask.estado, "terminado"),
          isNull(schema.projectTask.archivedAt),
          advisor ? eq(schema.projectTask.assigneeId, user.userId) : undefined
        )
      )
      .orderBy(asc(schema.projectTask.dueDate))
      .limit(20),
    db.select({ count: count() }).from(schema.quote).where(
      scoped(
        schema.quote.organizationId,
        org,
        gte(schema.quote.createdAt, periodStart),
        inArray(schema.quote.status, ["sent", "accepted", "rejected", "expired"]),
        isNull(schema.quote.archivedAt),
        advisor ? inArray(schema.quote.contactId, assignedContactIds ?? []) : undefined
      )
    ),
    db.select({ count: count() }).from(schema.message).where(
      scoped(
        schema.message.organizationId,
        org,
        eq(schema.message.aiGenerated, true),
        eq(schema.message.direction, "out"),
        gte(schema.message.createdAt, dayStart),
        advisor ? inArray(schema.message.conversationId, assignedConversationIds) : undefined
      )
    ),
    db
      .select({
        name: schema.agentProfile.name,
        enabled: schema.agentProfile.enabled,
        disabledChannels: schema.agentProfile.disabledChannels,
      })
      .from(schema.agentProfile)
      .where(scoped(schema.agentProfile.organizationId, org))
      .limit(1),
    db
      .select({ createdAt: schema.message.createdAt })
      .from(schema.message)
      .where(
        scoped(
          schema.message.organizationId,
          org,
          eq(schema.message.aiGenerated, true),
          eq(schema.message.direction, "out"),
          advisor ? inArray(schema.message.conversationId, assignedConversationIds) : undefined
        )
      )
      .orderBy(desc(schema.message.createdAt))
      .limit(1),
    advisor
      ? Promise.resolve([])
      : db
          .select({ monto: schema.payment.monto })
          .from(schema.payment)
          .where(scoped(schema.payment.organizationId, org, gte(schema.payment.fecha, periodStart))),
    advisor
      ? Promise.resolve([])
      : db
          .select({ monto: schema.expense.monto })
          .from(schema.expense)
          .where(scoped(schema.expense.organizationId, org, gte(schema.expense.fecha, periodStart))),
  ]);

  const incomeCents = incomeRows.reduce((sum, row) => sum + row.monto, 0);
  const expenseCents = expenseRows.reduce((sum, row) => sum + row.monto, 0);
  const agent = agentRows[0];

  return {
    scope: user.scope,
    period: { from: periodStart.toISOString(), to: now.toISOString() },
    unit: "cents",
    currency: "MXN",
    metrics: {
      agentResponses24h: agentResponseRows[0]?.count ?? 0,
      newLeads: newLeadsRows[0]?.count ?? 0,
      quotes: quoteRows[0]?.count ?? 0,
      incomeCents: advisor ? null : incomeCents,
      expenseCents: advisor ? null : expenseCents,
      netCents: advisor ? null : incomeCents - expenseCents,
      upcomingAppointments: appointmentRows.length,
      openTasks: taskRows.length,
    },
    appointments: appointmentRows.map((item) => ({
      id: item.id,
      title: item.title ?? item.contactName,
      status: item.status,
      scheduledAt: item.scheduledAt.toISOString(),
      location: item.location,
      notes: item.notes,
      responsible: item.userId === user.userId,
    })),
    activities: activityRows.map((item) => ({
      id: item.id,
      type: "stage",
      title: `Oportunidad movida a «${item.toStageName}»`,
      fromStageName: item.fromStageName,
      occurredAt: item.occurredAt.toISOString(),
      actorUserId: item.actorUserId,
    })),
    tasks: taskRows.map((item) => ({
      id: item.id,
      title: item.title,
      status: item.estado,
      priority: item.priority,
      dueDate: item.dueDate?.toISOString() ?? null,
    })),
    agent: {
      name: agent?.name ?? null,
      enabled: agent?.enabled ?? false,
      disabledChannels: agent?.disabledChannels ?? [],
      responses24h: agentResponseRows[0]?.count ?? 0,
      lastReplyAt: lastAgentReplyRows[0]?.createdAt.toISOString() ?? null,
    },
  };
}

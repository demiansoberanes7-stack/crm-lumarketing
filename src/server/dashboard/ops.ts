import { and, asc, desc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { followUpMetrics } from "@/server/outcomes/service";
import { getBusinessSettings } from "@/server/business-settings";

/**
 * Datos del panel de operaciones del dashboard.
 *
 * Todo sale de tablas que el CRM ya escribe. Lo que NO existe se declara como
 * tal y la interfaz lo pinta como ausente: no hay estado «running/idle» del
 * agente (los turnos silenciosos solo van al log), así que el estado se deriva
 * de señales que sí son reales —perfil encendido, canales apagados, última
 * respuesta de IA, traspasos— y no se inventa uno.
 */
export type OpsAgent = {
  configured: boolean;
  name: string | null;
  enabled: boolean;
  disabledChannels: string[];
  aiReplies24h: number;
  manualReplies24h: number;
  lastAiReplyAt: string | null;
  activeConversations: number;
  handoffs24h: number;
  pendingAppointments: number;
  scheduledAppointments: number;
};

export type OpsSeriesPoint = {
  day: string;
  ai: number;
  manual: number;
  inbound: number;
};

export type OpsScheduledTask = {
  id: string;
  title: string;
  projectName: string | null;
  assigneeName: string | null;
  priority: string | null;
  status: string;
  dueDate: string | null;
};

export type OpsActivityItem = {
  id: string;
  kind: "cotizacion" | "etapa" | "agente";
  title: string;
  detail: string | null;
  at: string;
  href: string;
};

export function activityDetailForQuote(quoteNumber: string | null, contactName: string | null): string {
  return [quoteNumber ? `Cotización ${quoteNumber}` : null, contactName ? `Para: ${contactName}` : "Cliente sin contacto vinculado"]
    .filter(Boolean)
    .join(" · ");
}

export function activityDetailForStage(fromStageName: string | null, contactName: string | null): string {
  return [fromStageName ? `De: ${fromStageName}` : null, contactName ? `Prospecto: ${contactName}` : "Prospecto sin nombre"]
    .filter(Boolean)
    .join(" · ");
}

export type OpsAppointment = {
  id: string;
  title: string;
  scheduledAt: string;
  status: string;
  activityType: string;
  contactName: string | null;
  assigneeName: string | null;
  location: string | null;
  notes: string | null;
};

export type OpsData = {
  agent: OpsAgent;
  series: OpsSeriesPoint[];
  scheduled: OpsScheduledTask[];
  activity: OpsActivityItem[];
  /** Zona del negocio: en ella se escriben las horas de las citas. */
  timezone: string;
  appointments: OpsAppointment[];
  followUps: Awaited<ReturnType<typeof followUpMetrics>>;
  /** Ventana del gráfico, para que el cliente rellene días sin actividad. */
  from: string;
  to: string;
};

const CACHE_TTL_MS = 60_000;
const opsCache = new Map<string, { data: OpsData; expiresAt: number }>();

/** Alguien acaba de decir en qué terminó algo: el panel no espera a que caduque la copia. */
export function forgetOps(organizationId: string): void {
  for (const key of opsCache.keys()) if (key.startsWith(`${organizationId}:`)) opsCache.delete(key);
}

const PERIOD_DAYS: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90, "1y": 365 };

export function opsPeriodStart(period: string, now = new Date()): Date {
  const days = PERIOD_DAYS[period] ?? 30;
  return new Date(now.getTime() - days * 86_400_000);
}

/** Serie diaria: los días sin mensajes no vienen en el agregado, se rellenan. */
export function fillSeries(
  points: OpsSeriesPoint[],
  from: Date,
  to: Date
): OpsSeriesPoint[] {
  const byDay = new Map(points.map((p) => [p.day, p]));
  const out: OpsSeriesPoint[] = [];
  const cursor = new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())
  );
  const last = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  // Tope defensivo: una serie anual son 366 puntos, no una lista sin fin.
  for (let i = 0; cursor.getTime() <= last && i < 400; i += 1) {
    const day = cursor.toISOString().slice(0, 10);
    out.push(byDay.get(day) ?? { day, ai: 0, manual: 0, inbound: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

export async function queryOps(
  orgId: string,
  period: string,
  now = new Date(),
  access?: { userId: string; admin: boolean }
): Promise<OpsData> {
  const accessKey = access ? access.admin ? "admin" : `user:${access.userId}` : "all";
  const cacheKey = `${orgId}:${period}:${accessKey}`;
  const cached = opsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.data;

  const db = getDb();
  const from = opsPeriodStart(period, now);
  const since24h = new Date(now.getTime() - 86_400_000);
  // Drizzle anula los serializadores de fecha de postgres.js: un Date crudo
  // interpolado en `sql` (sin columna que lo codifique) revienta en Bind.
  const since24hIso = since24h.toISOString();
  const m = schema.message;
  const c = schema.conversation;
  // Los chats del Laboratorio no son actividad con clientes.
  const realConversation = and(eq(c.id, m.conversationId), eq(c.isTest, false));

  // Mensajes y conversaciones de los contactos a cargo de esta persona.
  const ownConversation = access && !access.admin
    ? sql`exists (select 1 from conversation own_cv inner join contact own_ct on own_ct.id = own_cv.contact_id
        where own_cv.id = ${m.conversationId} and own_cv.organization_id = ${orgId} and own_ct.assigned_user_id = ${access.userId})`
    : undefined;

  const [profileRows, conversationRow, msg24Row, lastAiRow, seriesRows, schedRows, appointmentRow, quoteRows, stageRows, agentRows, appointmentHistory, followUps] =
    await Promise.all([
      db
        .select({
          enabled: schema.agentProfile.enabled,
          name: schema.agentProfile.name,
          disabledChannels: schema.agentProfile.disabledChannels,
        })
        .from(schema.agentProfile)
        .where(eq(schema.agentProfile.organizationId, orgId))
        .limit(1),
      db
        .select({
          // «Activa» sin estado en la tabla solo puede significar «con mensajes
          // en las últimas 24 h»; no se cuenta la cartera histórica.
          active: sql<number>`count(*) filter (where ${c.lastMessageAt} >= ${since24hIso}::timestamptz)::int`,
          handoffs: sql<number>`count(*) filter (where ${c.handoffAt} >= ${since24hIso}::timestamptz)::int`,
        })
        .from(c)
        .where(and(
          eq(c.organizationId, orgId),
          eq(c.isTest, false),
          access && !access.admin
            ? sql`exists (select 1 from contact own_ct where own_ct.id = ${c.contactId} and own_ct.organization_id = ${orgId} and own_ct.assigned_user_id = ${access.userId})`
            : undefined
        )),
      db
        .select({
          ai: sql<number>`count(*) filter (where ${m.aiGenerated} and ${m.direction} = 'out' and ${m.status} <> 'failed')::int`,
          manual: sql<number>`count(*) filter (where not ${m.aiGenerated} and ${m.direction} = 'out' and ${m.status} <> 'failed')::int`,
        })
        .from(m)
        .innerJoin(c, realConversation)
        .where(and(eq(m.organizationId, orgId), gte(m.createdAt, since24h), ownConversation)),
      db
        .select({ at: sql<string | null>`max(${m.createdAt})` })
        .from(m)
        .innerJoin(c, realConversation)
        .where(
          and(
            eq(m.organizationId, orgId),
            eq(m.aiGenerated, true),
            eq(m.direction, "out"),
            sql`${m.status} <> 'failed'`,
            ownConversation
          )
        ),
      db
        .select({
          day: sql<string>`to_char(date_trunc('day', ${m.createdAt}), 'YYYY-MM-DD')`,
          ai: sql<number>`count(*) filter (where ${m.aiGenerated} and ${m.direction} = 'out' and ${m.status} <> 'failed')::int`,
          manual: sql<number>`count(*) filter (where not ${m.aiGenerated} and ${m.direction} = 'out' and ${m.status} <> 'failed')::int`,
          inbound: sql<number>`count(*) filter (where ${m.direction} = 'in')::int`,
        })
        .from(m)
        .innerJoin(c, realConversation)
        .where(and(eq(m.organizationId, orgId), gte(m.createdAt, from), ownConversation))
        .groupBy(sql`1`)
        .orderBy(sql`1`),
      db
        .select({
          id: schema.projectTask.id,
          title: schema.projectTask.title,
          projectName: schema.project.name,
          assigneeName: schema.user.name,
          priority: schema.projectTask.priority,
          status: schema.projectTask.estado,
          dueDate: schema.projectTask.dueDate,
        })
        .from(schema.projectTask)
        .leftJoin(schema.project, eq(schema.project.id, schema.projectTask.projectId))
        .leftJoin(schema.user, eq(schema.user.id, schema.projectTask.assigneeId))
        .where(
          and(
            eq(schema.projectTask.organizationId, orgId),
            isNull(schema.projectTask.archivedAt),
            sql`${schema.projectTask.estado} <> 'terminado'`,
            access && !access.admin ? eq(schema.projectTask.assigneeId, access.userId) : undefined
          )
        )
        .orderBy(
          sql`${schema.projectTask.dueDate} is null`,
          asc(schema.projectTask.dueDate),
          desc(schema.projectTask.createdAt)
        )
        .limit(8),
      db
        .select({
          // `agendada` is the only open booking status: past rows are still
          // pending completion, while future rows are upcoming appointments.
          pending: sql<number>`count(*) filter (where ${schema.booking.status} = 'agendada' and ${schema.booking.scheduledAt} < ${now.toISOString()}::timestamp)::int`,
          scheduled: sql<number>`count(*) filter (where ${schema.booking.status} = 'agendada' and ${schema.booking.scheduledAt} >= ${now.toISOString()}::timestamp)::int`,
        })
        .from(schema.booking)
        .where(
          and(
            eq(schema.booking.organizationId, orgId),
            eq(schema.booking.kind, "session"),
            eq(schema.booking.isTest, false),
            access && !access.admin ? eq(schema.booking.userId, access.userId) : undefined
          )
        ),
      db
        .select({
          id: schema.quoteEvent.id,
          eventType: schema.quoteEvent.eventType,
          quoteId: schema.quoteEvent.quoteId,
          createdAt: schema.quoteEvent.createdAt,
          quoteNumber: schema.quote.quoteNumber,
          contactName: schema.contact.name,
        })
        .from(schema.quoteEvent)
        .leftJoin(
          schema.quote,
          and(eq(schema.quote.id, schema.quoteEvent.quoteId), eq(schema.quote.organizationId, orgId))
        )
        .leftJoin(
          schema.contact,
          and(eq(schema.contact.id, schema.quote.contactId), eq(schema.contact.organizationId, orgId))
        )
        .where(and(
          eq(schema.quoteEvent.organizationId, orgId),
          access && !access.admin
            ? or(eq(schema.quote.createdBy, access.userId), eq(schema.contact.assignedUserId, access.userId))
            : undefined
        ))
        .orderBy(desc(schema.quoteEvent.createdAt))
        .limit(6),
      db
        .select({
          id: schema.leadStageEvent.id,
          fromStageName: schema.leadStageEvent.fromStageName,
          toStageName: schema.leadStageEvent.toStageName,
          contactId: schema.leadStageEvent.contactId,
          contactName: schema.contact.name,
          occurredAt: schema.leadStageEvent.occurredAt,
        })
        .from(schema.leadStageEvent)
        .leftJoin(
          schema.contact,
          and(eq(schema.contact.id, schema.leadStageEvent.contactId), eq(schema.contact.organizationId, orgId))
        )
        .where(and(
          eq(schema.leadStageEvent.organizationId, orgId),
          access && !access.admin ? eq(schema.contact.assignedUserId, access.userId) : undefined
        ))
        .orderBy(desc(schema.leadStageEvent.occurredAt))
        .limit(6),
      db
        .select({
          id: m.id,
          channel: c.channel,
          conversationId: m.conversationId,
          createdAt: m.createdAt,
        })
        .from(m)
        .innerJoin(c, realConversation)
        .innerJoin(schema.contact, eq(schema.contact.id, c.contactId))
        .where(
          and(
            eq(m.organizationId, orgId),
            eq(m.aiGenerated, true),
            eq(m.direction, "out"),
            sql`${m.status} <> 'failed'`,
            access && !access.admin ? eq(schema.contact.assignedUserId, access.userId) : undefined
          )
        )
        .orderBy(desc(m.createdAt))
        .limit(6),
      db
        .select({
          id: schema.booking.id,
          title: schema.booking.title,
          scheduledAt: schema.booking.scheduledAt,
          status: schema.booking.status,
          activityType: schema.booking.activityType,
          contactName: schema.contact.name,
          assigneeName: schema.user.name,
          location: schema.booking.location,
          notes: schema.booking.notes,
        })
        .from(schema.booking)
        .leftJoin(schema.contact, eq(schema.booking.contactId, schema.contact.id))
        .leftJoin(schema.user, eq(schema.booking.userId, schema.user.id))
        .where(
          and(
            eq(schema.booking.organizationId, orgId),
            eq(schema.booking.kind, "session"),
            eq(schema.booking.isTest, false),
            access && !access.admin ? eq(schema.booking.userId, access.userId) : undefined
          )
        )
        // Las fechas más cercanas: primero las próximas agendadas y después lo
        // demás (pasadas, canceladas), siempre de la más próxima a hoy a la más lejana.
        .orderBy(
          sql`(${schema.booking.status} = 'agendada' and ${schema.booking.scheduledAt} >= ${now.toISOString()}::timestamp) desc`,
          sql`abs(extract(epoch from (${schema.booking.scheduledAt} - ${now.toISOString()}::timestamp)))`,
          asc(schema.booking.id)
        )
        .limit(8),
      followUpMetrics(orgId, from, now, access && !access.admin ? access.userId : undefined),
    ]);

  const profile = profileRows[0];
  const series = fillSeries(
    seriesRows.map((r) => ({
      day: r.day,
      ai: Number(r.ai ?? 0),
      manual: Number(r.manual ?? 0),
      inbound: Number(r.inbound ?? 0),
    })),
    from,
    now
  );

  const activity: OpsActivityItem[] = [
    ...quoteRows.map((row) => ({
      id: `q-${row.id}`,
      kind: "cotizacion" as const,
      title: activityTitleForQuote(row.eventType),
      detail: activityDetailForQuote(row.quoteNumber, row.contactName),
      at: row.createdAt.toISOString(),
      href: "/quotes",
    })),
    ...stageRows.map((row) => ({
      id: `s-${row.id}`,
      kind: "etapa" as const,
      title: `Oportunidad movida a «${row.toStageName}»`,
      detail: activityDetailForStage(row.fromStageName, row.contactName),
      at: row.occurredAt.toISOString(),
      href: "/pipeline",
    })),
    ...agentRows.map((row) => ({
      id: `m-${row.id}`,
      kind: "agente" as const,
      title: "El agente respondió",
      detail: `Conversación de ${row.channel}`,
      at: row.createdAt.toISOString(),
      href: "/inbox",
    })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8);

  const lastAi = lastAiRow[0]?.at;
  const data: OpsData = {
    agent: {
      configured: Boolean(profile),
      name: profile?.name ?? null,
      enabled: profile?.enabled ?? false,
      disabledChannels: (profile?.disabledChannels as string[] | undefined) ?? [],
      aiReplies24h: Number(msg24Row[0]?.ai ?? 0),
      manualReplies24h: Number(msg24Row[0]?.manual ?? 0),
      lastAiReplyAt: lastAi ? new Date(lastAi).toISOString() : null,
      activeConversations: Number(conversationRow[0]?.active ?? 0),
      handoffs24h: Number(conversationRow[0]?.handoffs ?? 0),
      pendingAppointments: Number(appointmentRow[0]?.pending ?? 0),
      scheduledAppointments: Number(appointmentRow[0]?.scheduled ?? 0),
    },
    series,
    scheduled: schedRows.map((row) => ({
      id: row.id,
      title: row.title,
      projectName: row.projectName,
      assigneeName: row.assigneeName,
      priority: row.priority,
      status: row.status,
      dueDate: row.dueDate?.toISOString() ?? null,
    })),
    activity,
    timezone: (await getBusinessSettings(orgId)).timezone,
    appointments: appointmentHistory.map((row) => ({
      id: row.id,
      title: row.title ?? "Cita",
      scheduledAt: row.scheduledAt.toISOString(),
      status: row.status,
      activityType: row.activityType,
      contactName: row.contactName ?? null,
      assigneeName: row.assigneeName ?? null,
      location: row.location ?? null,
      notes: row.notes ?? null,
    })),
    followUps,
    from: from.toISOString(),
    to: now.toISOString(),
  };

  opsCache.set(cacheKey, { data, expiresAt: Date.now() + CACHE_TTL_MS });
  return data;
}

/** Etiqueta legible del evento de cotización; el tipo crudo va en el detalle. */
export function activityTitleForQuote(eventType: string): string {
  const labels: Record<string, string> = {
    created: "Cotización creada",
    sent: "Cotización enviada al cliente",
    viewed: "El cliente abrió la cotización",
    accepted: "Cotización aceptada",
    rejected: "Cotización rechazada",
    expired: "Cotización vencida",
    cancelled: "Cotización cancelada",
  };
  return labels[eventType] ?? `Cotización: ${eventType}`;
}

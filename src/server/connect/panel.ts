import { and, asc, count, desc, eq, gte, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { roleCanSee } from "@/config/nav";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { BUSINESS_TIMEZONE, zonedDateInput } from "@/lib/dates";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getEnv } from "@/lib/env";
import { toChannelProperty } from "@/lib/global-channel/property";
import { getBrandingContext } from "@/server/branding";
import { primaryImagesByProducts } from "@/server/catalog/images";
import { listCatalogProducts } from "@/server/catalog/service";
import { isSourceValue, SOURCE_LABELS } from "@/server/contact-source";
import type { ConnectUserAuth } from "@/server/connect/user-auth";
import { queryOps } from "@/server/dashboard/ops";
import { getMonthlyBalance } from "@/server/finances/service";
import { getNavPreferences } from "@/server/nav-preferences";
import { ensurePropertyOffersSchema } from "@/server/offers/schema";
import { listProjectMembers } from "@/server/projects/members";
import { listAllTasks } from "@/server/projects/tasks";
import { ensureReadSchema } from "@/server/read-schema";
import { ensureRentasSchema } from "@/server/rentas/schema";

const DAY_MS = 86_400_000;
const LEADS_LIMIT = 300;
const INVENTORY_LIMIT = 120;
const ROWS_LIMIT = 100;
const FINANCE_MONTHS = 3;

/** Pantallas del CRM que respaldan cada vista: si el dueño oculta todas, la vista no viaja. */
const MODULE_ROUTES = {
  leads: ["/pipeline", "/contacts"],
  inventory: ["/catalog"],
  work: ["/tareas", "/projects"],
  commercial: ["/contratos"],
  finance: ["/balance"],
} as const;

type PanelModule = keyof typeof MODULE_ROUTES;

export function panelModules(
  prefs: Pick<Awaited<ReturnType<typeof getNavPreferences>>, "hidden" | "roleVisibility">,
  user: Pick<ConnectUserAuth, "role" | "scope">
): Record<PanelModule, boolean> {
  const visible = (href: string) =>
    !prefs.hidden.includes(href) && roleCanSee(user.role, prefs.roleVisibility[href]);
  const open = (key: PanelModule) => MODULE_ROUTES[key].some(visible);
  return {
    leads: open("leads"),
    inventory: open("inventory"),
    work: open("work"),
    commercial: open("commercial"),
    // Las cifras del negocio nunca salen con la clave de un asesor.
    finance: user.scope === "admin" && open("finance"),
  };
}

/**
 * Vistas del panel de WordPress. Todo se filtra con la identidad de la clave:
 * un asesor recibe lo suyo y administración recibe la organización. Las
 * altas entran por `write.ts`; editar y borrar siguen ocurriendo en el CRM.
 */
export async function getConnectPanel(user: ConnectUserAuth) {
  await ensureReadSchema();
  const org = user.organizationId;
  const [prefs, { branding }] = await Promise.all([getNavPreferences(org), getBrandingContext(org)]);
  const modules = panelModules(prefs, user);
  const [dashboard, leads, inventory, work, commercial, finance, members] = await Promise.all([
    dashboardView(user),
    modules.leads ? leadsView(user) : null,
    modules.inventory ? inventoryView(user) : null,
    modules.work ? workView(user) : null,
    modules.commercial ? commercialView(user) : null,
    modules.finance ? financeView(org) : null,
    // Solo administración reparte trabajo; un asesor crea a su nombre.
    user.scope === "admin" ? listProjectMembers(org) : [],
  ]);
  return {
    brand: branding.name,
    crmUrl: getEnv().APP_BASE_URL.replace(/\/+$/, ""),
    timezone: BUSINESS_TIMEZONE,
    members: members.map(({ userId, name }) => ({ id: userId, name })),
    dashboard,
    leads,
    inventory,
    work,
    commercial,
    finance,
  };
}

async function dashboardView(user: ConnectUserAuth) {
  const db = getDb();
  const org = user.organizationId;
  const advisor = user.scope === "advisor";
  const now = new Date();
  const since24h = new Date(now.getTime() - DAY_MS);
  const own = <T>(condition: T) => (advisor ? condition : undefined);
  const { booking, contact, conversation, message, payment } = schema;

  const [ops, appointments, appointmentCounts, conversations, messages, income] = await Promise.all([
    queryOps(org, "30d", now, { userId: user.userId, admin: !advisor }),
    // `queryOps` no filtra por asesor la lista de citas; aquí sí es obligatorio.
    db
      .select({
        id: booking.id,
        title: booking.title,
        status: booking.status,
        activityType: booking.activityType,
        scheduledAt: booking.scheduledAt,
        location: booking.location,
        notes: booking.notes,
        contactName: contact.name,
        assigneeName: schema.user.name,
      })
      .from(booking)
      .leftJoin(contact, and(eq(contact.id, booking.contactId), eq(contact.organizationId, org)))
      .leftJoin(schema.user, eq(schema.user.id, booking.userId))
      .where(scoped(booking.organizationId, org, eq(booking.isTest, false), own(eq(booking.userId, user.userId))))
      .orderBy(desc(booking.scheduledAt))
      .limit(8),
    db
      .select({ upcoming: sql<boolean>`${gte(booking.scheduledAt, now)}`, total: count() })
      .from(booking)
      .where(
        scoped(
          booking.organizationId,
          org,
          eq(booking.isTest, false),
          eq(booking.status, "agendada"),
          own(eq(booking.userId, user.userId))
        )
      )
      .groupBy(sql`1`),
    db
      .select({ lastMessageAt: conversation.lastMessageAt, handoffAt: conversation.handoffAt })
      .from(conversation)
      .innerJoin(contact, and(eq(contact.id, conversation.contactId), eq(contact.organizationId, org)))
      .where(
        scoped(
          conversation.organizationId,
          org,
          eq(conversation.isTest, false),
          or(gte(conversation.lastMessageAt, since24h), gte(conversation.handoffAt, since24h)),
          own(eq(contact.assignedUserId, user.userId))
        )
      ),
    db
      .select({ ai: message.aiGenerated, total: count() })
      .from(message)
      .innerJoin(
        conversation,
        and(eq(conversation.id, message.conversationId), eq(conversation.organizationId, org), eq(conversation.isTest, false))
      )
      .innerJoin(contact, and(eq(contact.id, conversation.contactId), eq(contact.organizationId, org)))
      .where(
        scoped(
          message.organizationId,
          org,
          eq(message.direction, "out"),
          ne(message.status, "failed"),
          gte(message.createdAt, since24h),
          own(eq(contact.assignedUserId, user.userId))
        )
      )
      .groupBy(message.aiGenerated),
    advisor
      ? []
      : db
          .select({ total: count() })
          .from(payment)
          .where(scoped(payment.organizationId, org, gte(payment.fecha, new Date(now.getTime() - 30 * DAY_MS)))),
  ]);

  const recent = (value: Date | null) => value !== null && value >= since24h;
  return {
    agentReplies24h: messages.find((row) => row.ai)?.total ?? 0,
    teamReplies24h: messages.find((row) => !row.ai)?.total ?? 0,
    conversations24h: conversations.filter((row) => recent(row.lastMessageAt)).length,
    handoffs24h: conversations.filter((row) => recent(row.handoffAt)).length,
    incomeCount: income[0]?.total ?? 0,
    pendingAppointments: appointmentCounts.find((row) => !row.upcoming)?.total ?? 0,
    upcomingAppointments: appointmentCounts.find((row) => row.upcoming)?.total ?? 0,
    appointments: appointments.map((row) => ({
      ...row,
      title: row.title ?? row.contactName ?? "Cita",
      scheduledAt: row.scheduledAt.toISOString(),
    })),
    activity: ops.activity.map(({ kind, title, detail, at }) => ({ kind, title, detail, at })),
  };
}

async function leadsView(user: ConnectUserAuth) {
  await ensurePropertyOffersSchema();
  const db = getDb();
  const org = user.organizationId;
  const { catalogProduct, contact, lead, pipelineStage, propertyOffer } = schema;
  const where = scoped(
    lead.organizationId,
    org,
    isNull(lead.archivedAt),
    isNull(contact.archivedAt),
    eq(contact.isDraft, false),
    eq(pipelineStage.pipeline, "prospectos"),
    user.scope === "advisor" ? eq(contact.assignedUserId, user.userId) : undefined
  );
  const joinContact = and(eq(contact.id, lead.contactId), eq(contact.organizationId, org));
  const joinStage = and(eq(pipelineStage.id, lead.stageId), eq(pipelineStage.organizationId, org));
  const [rows, totals] = await Promise.all([
    db
      .select({
        id: lead.id,
        contactId: contact.id,
        name: contact.name,
        phone: contact.phone,
        channel: contact.channel,
        source: contact.source,
        ficha: contact.ficha,
        advisor: schema.user.name,
        stage: pipelineStage.name,
        stageKind: pipelineStage.kind,
        stagePosition: pipelineStage.position,
        createdAt: lead.createdAt,
      })
      .from(lead)
      .innerJoin(contact, joinContact)
      .innerJoin(pipelineStage, joinStage)
      .leftJoin(schema.user, eq(schema.user.id, contact.assignedUserId))
      .where(where)
      .orderBy(desc(lead.createdAt))
      .limit(LEADS_LIMIT),
    db.select({ total: count() }).from(lead).innerJoin(contact, joinContact).innerJoin(pipelineStage, joinStage).where(where),
  ]);

  // El interés es la propiedad de su oferta más reciente o, sin oferta, la que pidió al registrarse.
  const contactIds = [...new Set(rows.map((row) => row.contactId))];
  const offers = contactIds.length
    ? await db
        .select({ contactId: propertyOffer.contactId, property: catalogProduct.name })
        .from(propertyOffer)
        .innerJoin(
          catalogProduct,
          and(eq(catalogProduct.id, propertyOffer.propertyId), eq(catalogProduct.organizationId, org))
        )
        .where(scoped(propertyOffer.organizationId, org, inArray(propertyOffer.contactId, contactIds)))
        .orderBy(asc(propertyOffer.updatedAt))
    : [];
  const interest = new Map(offers.map((row) => [row.contactId, row.property]));

  return {
    total: totals[0]?.total ?? 0,
    items: rows.map(({ channel, source, ficha, createdAt, ...row }) => ({
      ...row,
      interest: interest.get(row.contactId) ?? requestedProperty(ficha),
      origin: isSourceValue(source) ? SOURCE_LABELS[source] : CHANNEL_LABEL[channel as Channel] ?? channel,
      createdAt: createdAt.toISOString(),
    })),
  };
}

function requestedProperty(ficha: unknown): string | null {
  const value = (ficha as Record<string, unknown> | null)?.propiedad_interes;
  return typeof value === "string" ? value : null;
}

async function inventoryView(user: ConnectUserAuth) {
  const advisor = user.scope === "advisor";
  // Mismo alcance que Inventario en el CRM: lo propio y lo que nadie tiene asignado.
  const products = await listCatalogProducts(user.organizationId, {
    limit: null,
    assignedUserId: advisor ? user.userId : undefined,
    includeUnassigned: advisor,
  });
  const newest = [...products]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, INVENTORY_LIMIT);
  const images = await primaryImagesByProducts(user.organizationId, newest.map((product) => product.id));
  const crmBaseUrl = getEnv().APP_BASE_URL;
  return {
    total: products.length,
    items: newest.map((product) => {
      const image = images[product.id]?.url;
      const item = toChannelProperty(product, image ? [image] : [], { crmBaseUrl, siteUrl: crmBaseUrl });
      return {
        id: item.id,
        name: item.title,
        kind: item.clase,
        type: item.tipo,
        operation: item.operacion,
        location: item.ubicacion,
        status: item.estado,
        priceCents: product.price > 0 ? product.price : null,
        currency: item.moneda,
        bedrooms: item.recamaras,
        bathrooms: item.banos,
        areaM2: item.construccion_m2 ?? item.terreno_m2,
        image: item.image,
        featured: product.caracteristicas?.Destacada === "true",
      };
    }),
  };
}

async function workView(user: ConnectUserAuth) {
  const advisor = user.scope === "advisor";
  const org = user.organizationId;
  const today = zonedDateInput();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [tasks, projects] = await Promise.all([
    listAllTasks(org, { assigneeId: advisor ? user.userId : undefined }),
    getDb()
      .select({ total: count() })
      .from(schema.project)
      .where(
        scoped(
          schema.project.organizationId,
          org,
          isNull(schema.project.archivedAt),
          ne(schema.project.estado, "cerrado"),
          advisor ? eq(schema.project.assignedUserId, user.userId) : undefined
        )
      ),
  ]);
  const open = tasks
    .filter((task) => task.estado !== "terminado")
    .sort((a, b) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity));
  // Los vencimientos se capturan como fecha (mediodía): se comparan por día, sin zona.
  const due = (task: (typeof tasks)[number]) => task.dueDate?.toISOString().slice(0, 10) ?? null;
  return {
    openTasks: open.length,
    dueToday: open.filter((task) => due(task) === today).length,
    overdue: open.filter((task) => (due(task) ?? today) < today).length,
    activeProjects: projects[0]?.total ?? 0,
    completedThisMonth: tasks.filter(
      (task) => task.estado === "terminado" && zonedDateInput(task.updatedAt) >= monthStart
    ).length,
    tasks: open.slice(0, ROWS_LIMIT).map((task) => ({
      id: task.id,
      title: task.title,
      project: task.projectName,
      assignee: task.assigneeName,
      priority: task.priority,
      status: task.estado,
      dueDate: due(task),
    })),
  };
}

async function commercialView(user: ConnectUserAuth) {
  await Promise.all([ensurePropertyOffersSchema(), ensureRentasSchema()]);
  const db = getDb();
  const org = user.organizationId;
  const { catalogProduct, contact, contractDocument, propertyOffer, rentalContract } = schema;
  const own = (...conditions: SQL[]) => (user.scope === "advisor" ? or(...conditions) : undefined);
  const mine = eq(contact.assignedUserId, user.userId);
  const [offers, documents, rentals] = await Promise.all([
    db
      .select({
        id: propertyOffer.id,
        code: propertyOffer.code,
        contact: contact.name,
        property: catalogProduct.name,
        amountCents: propertyOffer.currentAmountCents,
        currency: propertyOffer.currency,
        status: propertyOffer.status,
        updatedAt: propertyOffer.updatedAt,
      })
      .from(propertyOffer)
      .innerJoin(contact, and(eq(contact.id, propertyOffer.contactId), eq(contact.organizationId, org)))
      .innerJoin(
        catalogProduct,
        and(eq(catalogProduct.id, propertyOffer.propertyId), eq(catalogProduct.organizationId, org))
      )
      .where(scoped(propertyOffer.organizationId, org, own(eq(propertyOffer.advisorUserId, user.userId), mine)))
      .orderBy(desc(propertyOffer.updatedAt)),
    db
      .select({ total: count() })
      .from(contractDocument)
      .leftJoin(contact, and(eq(contact.id, contractDocument.contactId), eq(contact.organizationId, org)))
      .where(scoped(contractDocument.organizationId, org, own(mine))),
    db
      .select({ total: count() })
      .from(rentalContract)
      .leftJoin(contact, and(eq(contact.id, rentalContract.contactId), eq(contact.organizationId, org)))
      .where(
        scoped(
          rentalContract.organizationId,
          org,
          eq(rentalContract.status, "vigente"),
          own(eq(rentalContract.assignedUserId, user.userId), mine)
        )
      ),
  ]);
  return {
    totalOffers: offers.length,
    negotiating: offers.filter((offer) => offer.status === "negociacion").length,
    contracts: documents[0]?.total ?? 0,
    activeRentals: rentals[0]?.total ?? 0,
    offers: offers.slice(0, ROWS_LIMIT).map((offer) => ({ ...offer, updatedAt: offer.updatedAt.toISOString() })),
  };
}

/** `YYYY-MM` de los últimos meses, del más antiguo al actual. */
export function recentMonths(today: string, months: number): string[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return Array.from({ length: months }, (_, index) =>
    new Date(Date.UTC(year, month - months + index, 1)).toISOString().slice(0, 7)
  );
}

async function financeView(org: string) {
  const db = getDb();
  const { charge, companyDebt, payment } = schema;
  const today = zonedDateInput();
  const months = recentMonths(today, FINANCE_MONTHS);
  const from = new Date(`${months[0]}-01T00:00:00Z`);
  const monthStart = new Date(`${months[FINANCE_MONTHS - 1]}-01T00:00:00Z`);
  // El panel muestra una sola moneda: la de siempre. Los dólares se ven en Balance.
  const open = and(inArray(charge.status, ["pendiente", "parcial"]), eq(charge.currency, "MXN"));
  const balance = sql<number>`coalesce(sum(${charge.totalAmount} - ${charge.paidAmount}), 0)::float8`;
  const byMonth = (column: SQL | typeof payment.fecha | typeof charge.dueDate) => sql<string>`to_char(${column}, 'YYYY-MM')`;
  const [receivable, overdue, monthly, paymentCount, debts, collected, pending] = await Promise.all([
    db.select({ cents: balance, total: count() }).from(charge).where(scoped(charge.organizationId, org, open)),
    db
      .select({ cents: balance })
      .from(charge)
      .where(scoped(charge.organizationId, org, open, lt(charge.dueDate, new Date(`${today}T00:00:00Z`)))),
    getMonthlyBalance(org),
    db
      .select({ total: count() })
      .from(payment)
      .where(scoped(payment.organizationId, org, gte(payment.fecha, monthStart), eq(payment.currency, "MXN"))),
    db
      .select({ total: count() })
      .from(companyDebt)
      .where(
        scoped(companyDebt.organizationId, org, inArray(companyDebt.status, ["pendiente", "pagada_parcial", "vencida"]))
      ),
    db
      .select({ month: byMonth(payment.fecha), cents: sql<number>`coalesce(sum(${payment.monto}), 0)::float8` })
      .from(payment)
      .where(scoped(payment.organizationId, org, gte(payment.fecha, from), eq(payment.currency, "MXN")))
      .groupBy(sql`1`),
    db
      .select({ month: byMonth(charge.dueDate), cents: balance })
      .from(charge)
      .where(scoped(charge.organizationId, org, open, gte(charge.dueDate, from)))
      .groupBy(sql`1`),
  ]);
  const centsIn = (rows: { month: string; cents: number }[], month: string) =>
    rows.find((row) => row.month === month)?.cents ?? 0;
  return {
    receivableCents: receivable[0]?.cents ?? 0,
    receivableCount: receivable[0]?.total ?? 0,
    overdueCents: overdue[0]?.cents ?? 0,
    collectedCents: monthly.ingresos,
    collectedCount: paymentCount[0]?.total ?? 0,
    expenseCents: monthly.egresos,
    activeDebts: debts[0]?.total ?? 0,
    months: months.map((month) => ({
      month,
      collectedCents: centsIn(collected, month),
      pendingCents: centsIn(pending, month),
    })),
  };
}

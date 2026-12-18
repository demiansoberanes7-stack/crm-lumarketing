import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, notInArray, or, sql, type AnyColumn } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type {
  AdvisorRow,
  AlertRow,
  ConversationRow,
  ClosedOfferRow,
  CustomerValueRow,
  ExperimentAssignmentRow,
  LeadFeatureRow,
  ModelVersionRow,
  MonthlyPoint,
  PropertyRow,
  TargetRow,
  RentalRow,
  SourceLeadRow,
  StageDefinition,
  StageEventRow,
  Window,
} from "./types";

const ROW_LIMIT = 20_000;

function assigned(column: AnyColumn, admin: boolean, userId: string) {
  return admin ? undefined : eq(column, userId);
}

export async function queryStageEvents(
  organizationId: string,
  window: Window,
  admin: boolean,
  userId: string
): Promise<StageEventRow[]> {
  return getDb()
    .select({
      leadId: schema.leadStageEvent.leadId,
      stageId: schema.leadStageEvent.toStageId,
      stageName: schema.leadStageEvent.toStageName,
      stageKind: schema.leadStageEvent.toStageKind,
      stagePosition: schema.pipelineStage.position,
      occurredAt: schema.leadStageEvent.occurredAt,
      advisorId: schema.contact.assignedUserId,
    })
    .from(schema.leadStageEvent)
    .innerJoin(schema.pipelineStage, eq(schema.leadStageEvent.toStageId, schema.pipelineStage.id))
    .innerJoin(schema.lead, eq(schema.leadStageEvent.leadId, schema.lead.id))
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .where(and(
      scoped(schema.leadStageEvent.organizationId, organizationId),
      gte(schema.leadStageEvent.occurredAt, window.from),
      lt(schema.leadStageEvent.occurredAt, window.to),
      assigned(schema.contact.assignedUserId, admin, userId)
    ))
    .limit(ROW_LIMIT);
}

export async function queryStageDefinitions(organizationId: string): Promise<StageDefinition[]> {
  return getDb().select({
    id: schema.pipelineStage.id,
    name: schema.pipelineStage.name,
    kind: schema.pipelineStage.kind,
    position: schema.pipelineStage.position,
  }).from(schema.pipelineStage).where(and(
    scoped(schema.pipelineStage.organizationId, organizationId),
    eq(schema.pipelineStage.pipeline, "prospectos")
  )).orderBy(asc(schema.pipelineStage.position));
}

export async function querySourceLeads(
  organizationId: string,
  window: Window,
  admin: boolean,
  userId: string
): Promise<SourceLeadRow[]> {
  return getDb()
    .select({
      leadId: schema.lead.id,
      source: schema.contact.source,
      channel: schema.contact.channel,
      won: sql<boolean>`exists (select 1 from "lead_stage_event" e where e.organization_id = "lead".organization_id and e.lead_id = "lead".id and e.to_stage_kind = 'won')`,
      amountCents: schema.lead.amountCents,
      advisorId: schema.contact.assignedUserId,
    })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .where(and(
      scoped(schema.lead.organizationId, organizationId),
      gte(schema.lead.createdAt, window.from),
      lt(schema.lead.createdAt, window.to),
      assigned(schema.contact.assignedUserId, admin, userId)
    ))
    .limit(ROW_LIMIT);
}

export async function queryConversations(
  organizationId: string,
  window: Window,
  admin: boolean,
  userId: string
): Promise<ConversationRow[]> {
  return getDb()
    .select({
      conversationId: schema.conversation.id,
      channel: schema.conversation.channel,
      firstInboundAt: schema.conversation.firstInboundAt,
      firstResponseAt: schema.conversation.firstResponseAt,
      won: sql<boolean>`exists (select 1 from "lead_stage_event" e inner join "lead" l on l.id = e.lead_id and l.organization_id = e.organization_id where l.organization_id = "contact".organization_id and l.contact_id = "contact".id and e.to_stage_kind = 'won')`,
      advisorId: schema.contact.assignedUserId,
    })
    .from(schema.conversation)
    .innerJoin(schema.contact, eq(schema.conversation.contactId, schema.contact.id))
    .where(and(
      scoped(schema.conversation.organizationId, organizationId),
      eq(schema.conversation.isTest, false),
      gte(schema.conversation.createdAt, window.from),
      lt(schema.conversation.createdAt, window.to),
      assigned(schema.contact.assignedUserId, admin, userId)
    ))
    .limit(ROW_LIMIT);
}

export async function queryAdvisors(
  organizationId: string,
  window: Window,
  admin: boolean,
  userId: string
): Promise<AdvisorRow[]> {
  const leads = await getDb()
    .select({
      userId: schema.member.userId,
      userName: schema.user.name,
      leadId: schema.lead.id,
      won: sql<boolean>`exists (select 1 from "lead_stage_event" e where e.organization_id = "lead".organization_id and e.lead_id = "lead".id and e.to_stage_kind = 'won')`,
      amountCents: schema.lead.amountCents,
    })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .leftJoin(schema.member, and(
      eq(schema.member.userId, schema.contact.assignedUserId),
      eq(schema.member.organizationId, organizationId)
    ))
    .leftJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(and(
      scoped(schema.lead.organizationId, organizationId),
      gte(schema.lead.createdAt, window.from),
      lt(schema.lead.createdAt, window.to),
      assigned(schema.contact.assignedUserId, admin, userId)
    ))
    .limit(ROW_LIMIT);

  const visits = await getDb()
    .select({ userId: schema.booking.userId, count: schema.booking.id })
    .from(schema.booking)
    .innerJoin(schema.contact, eq(schema.booking.contactId, schema.contact.id))
    .where(and(
      scoped(schema.booking.organizationId, organizationId),
      eq(schema.booking.activityType, "visita"),
      eq(schema.booking.status, "realizada"),
      gte(schema.booking.scheduledAt, window.from),
      lt(schema.booking.scheduledAt, window.to),
      admin ? undefined : eq(schema.booking.userId, userId)
    ));

  const visitCounts = new Map<string, number>();
  for (const row of visits) visitCounts.set(row.userId ?? "", (visitCounts.get(row.userId ?? "") ?? 0) + 1);

  const byUser = new Map<string, AdvisorRow>();
  for (const row of leads) {
    const id = row.userId ?? "sin_asignar";
    const current = byUser.get(id) ?? {
      userId: id,
      userName: row.userName ?? "Sin asignar",
      leads: 0,
      visits: visitCounts.get(id) ?? 0,
      wins: 0,
      revenueCents: 0,
      commissionCents: 0,
    };
    current.leads++;
    if (row.won) {
      current.wins++;
      current.revenueCents += row.amountCents ?? 0;
    }
    byUser.set(id, current);
  }
  return [...byUser.values()].sort((a, b) => b.revenueCents - a.revenueCents);
}

export async function queryAlerts(
  organizationId: string,
  now: Date,
  admin: boolean,
  userId: string
): Promise<AlertRow[]> {
  const staleCutoff = new Date(now.getTime() - 7 * 86_400_000);
  const propertyCutoff = new Date(now.getTime() - 30 * 86_400_000);
  const alerts: AlertRow[] = [];

  const recentLeadIds = getDb()
    .select({ id: schema.leadStageEvent.leadId })
    .from(schema.leadStageEvent)
    .where(and(
      scoped(schema.leadStageEvent.organizationId, organizationId),
      gte(schema.leadStageEvent.occurredAt, staleCutoff)
    ));

  const staleLeads = await getDb()
    .select({
      id: schema.lead.id,
      createdAt: schema.lead.createdAt,
      assignedUserId: schema.contact.assignedUserId,
    })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .where(and(
      scoped(schema.lead.organizationId, organizationId),
      lt(schema.lead.createdAt, staleCutoff),
      notInArray(schema.lead.id, recentLeadIds),
      assigned(schema.contact.assignedUserId, admin, userId)
    ))
    .limit(50);
  for (const row of staleLeads) {
    alerts.push({
      kind: "lead_sin_seguimiento",
      id: row.id,
      label: "Lead sin movimiento en 7 días",
      ageDays: Math.floor((now.getTime() - row.createdAt.getTime()) / 86_400_000),
      advisorId: row.assignedUserId,
    });
  }

  const pendingVisits = await getDb()
    .select({
      id: schema.booking.id,
      scheduledAt: schema.booking.scheduledAt,
      userId: schema.booking.userId,
    })
    .from(schema.booking)
    .where(and(
      scoped(schema.booking.organizationId, organizationId),
      eq(schema.booking.activityType, "visita"),
      inArray(schema.booking.status, ["agendada", "realizada"]),
      lt(schema.booking.scheduledAt, now),
      isNull(schema.booking.visitOutcome),
      admin ? undefined : eq(schema.booking.userId, userId)
    ))
    .limit(50);
  for (const row of pendingVisits) {
    alerts.push({
      kind: "visita_sin_resultado",
      id: row.id,
      label: "Visita realizada sin resultado registrado",
      ageDays: Math.floor((now.getTime() - row.scheduledAt.getTime()) / 86_400_000),
      advisorId: row.userId,
    });
  }

  const activeProperties = getDb()
    .select({ id: schema.propertyOffer.propertyId })
    .from(schema.propertyOffer)
    .where(and(
      scoped(schema.propertyOffer.organizationId, organizationId),
      gte(schema.propertyOffer.createdAt, propertyCutoff)
    ));

  const quietProperties = await getDb()
    .select({ id: schema.catalogProduct.id, createdAt: schema.catalogProduct.createdAt })
    .from(schema.catalogProduct)
    .where(and(
      scoped(schema.catalogProduct.organizationId, organizationId),
      eq(schema.catalogProduct.estado, "disponible"),
      assigned(schema.catalogProduct.assignedUserId, admin, userId),
      notInArray(schema.catalogProduct.id, activeProperties)
    ))
    .limit(50);
  for (const row of quietProperties) {
    alerts.push({
      kind: "propiedad_sin_actividad",
      id: row.id,
      label: "Propiedad disponible sin ofertas en 30 días",
      ageDays: Math.floor((now.getTime() - row.createdAt.getTime()) / 86_400_000),
      advisorId: null,
    });
  }

  return alerts;
}

export async function queryHeadlines(
  organizationId: string,
  window: Window,
  admin: boolean,
  userId: string
): Promise<{ leads: number; wins: number; revenueCents: number }> {
  const rows = await getDb()
    .select({
      leadId: schema.lead.id,
      won: sql<boolean>`exists (select 1 from "lead_stage_event" e where e.organization_id = "lead".organization_id and e.lead_id = "lead".id and e.to_stage_kind = 'won')`,
      amountCents: schema.lead.amountCents,
    })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .where(and(
      scoped(schema.lead.organizationId, organizationId),
      gte(schema.lead.createdAt, window.from),
      lt(schema.lead.createdAt, window.to),
      assigned(schema.contact.assignedUserId, admin, userId)
    ))
    .limit(ROW_LIMIT);
  return {
    leads: rows.length,
    wins: rows.filter((row) => row.won).length,
    revenueCents: rows.filter((row) => row.won).reduce((sum, row) => sum + (row.amountCents ?? 0), 0),
  };
}

/** Fase 2 — insumos de valor por cliente. Todo agregado en TS para no mezclar monedas. */
export async function queryCustomerValue(
  organizationId: string,
  admin: boolean,
  userId: string
): Promise<CustomerValueRow[]> {
  const offers = await getDb()
    .select({
      contactId: schema.propertyOffer.contactId,
      amountCents: sql<number>`coalesce(${schema.propertyOffer.closedPriceCents}, ${schema.propertyOffer.currentAmountCents})`,
      rateBps: sql<number>`coalesce(${schema.contact.commissionRateBps}, ${schema.catalogProduct.commissionRateBps})`,
    })
    .from(schema.propertyOffer)
    .innerJoin(schema.contact, eq(schema.propertyOffer.contactId, schema.contact.id))
    .innerJoin(schema.catalogProduct, eq(schema.propertyOffer.propertyId, schema.catalogProduct.id))
    .where(and(
      scoped(schema.propertyOffer.organizationId, organizationId),
      eq(schema.propertyOffer.status, "aceptada"),
      admin ? undefined : eq(schema.contact.assignedUserId, userId)
    ))
    .limit(ROW_LIMIT);

  const rentals = await getDb()
    .select({
      contactId: schema.rentalContract.contactId,
      monthlyRentCents: schema.rentalContract.monthlyRent,
      status: schema.rentalContract.status,
    })
    .from(schema.rentalContract)
    .where(and(
      scoped(schema.rentalContract.organizationId, organizationId),
      admin ? undefined : eq(schema.rentalContract.assignedUserId, userId)
    ))
    .limit(ROW_LIMIT);

  const contacts = await getDb()
    .select({
      id: schema.contact.id,
      name: schema.contact.name,
      zoneOfInterest: schema.contact.zoneOfInterest,
      budget: schema.contact.budget,
      updatedAt: schema.contact.updatedAt,
    })
    .from(schema.contact)
    .where(and(
      scoped(schema.contact.organizationId, organizationId),
      admin ? undefined : eq(schema.contact.assignedUserId, userId)
    ))
    .limit(ROW_LIMIT);

  const referrals = await getDb()
    .select({ contactId: schema.contact.referredByContactId })
    .from(schema.contact)
    .where(and(
      scoped(schema.contact.organizationId, organizationId),
      isNotNull(schema.contact.referredByContactId)
    ))
    .limit(ROW_LIMIT);

  const referralCounts = new Map<string, number>();
  for (const row of referrals) {
    if (!row.contactId) continue;
    referralCounts.set(row.contactId, (referralCounts.get(row.contactId) ?? 0) + 1);
  }
  const byContact = new Map<string, CustomerValueRow>();
  for (const contact of contacts) {
    byContact.set(contact.id, {
      contactId: contact.id,
      name: contact.name,
      zoneOfInterest: contact.zoneOfInterest,
      budget: contact.budget,
      purchases: 0,
      purchaseCents: 0,
      commissionCents: 0,
      rentals: 0,
      mrrCents: 0,
      referrals: referralCounts.get(contact.id) ?? 0,
      lastActivityAt: contact.updatedAt,
    });
  }
  for (const offer of offers) {
    if (!offer.contactId) continue;
    const row = byContact.get(offer.contactId);
    if (!row) continue;
    row.purchases++;
    row.purchaseCents += offer.amountCents ?? 0;
    row.commissionCents += Math.round(((offer.amountCents ?? 0) * (offer.rateBps ?? 0)) / 10_000);
  }
  for (const rental of rentals) {
    if (!rental.contactId) continue;
    const row = byContact.get(rental.contactId);
    if (!row || rental.status !== "vigente") continue;
    row.rentals++;
    row.mrrCents += rental.monthlyRentCents ?? 0;
  }
  return [...byContact.values()];
}

/** Fase 2 — contratos de renta con último pago conocido. */
export async function queryRentals(
  organizationId: string,
  admin: boolean,
  userId: string
): Promise<RentalRow[]> {
  // Alias explícitos: en SQL crudo Drizzle no califica las columnas de la
  // subconsulta, y `id` existe tanto en payment como en charge.
  const lastPayment = sql<Date | null>`(
    select max(p."fecha")
    from "payment" p
    inner join "charge" c on c."id" = p."charge_id"
    where c."rental_contract_id" = "rental_contract"."id"
  )`;
  return getDb()
    .select({
      contractId: schema.rentalContract.id,
      contactId: schema.rentalContract.contactId,
      propertyId: schema.rentalContract.inventoryId,
      monthlyRentCents: schema.rentalContract.monthlyRent,
      endDate: schema.rentalContract.endDate,
      status: schema.rentalContract.status,
      lastPaymentAt: lastPayment,
    })
    .from(schema.rentalContract)
    .where(and(
      scoped(schema.rentalContract.organizationId, organizationId),
      admin ? undefined : eq(schema.rentalContract.assignedUserId, userId)
    ))
    .limit(ROW_LIMIT);
}

/** Fase 3 — inventario con zona y superficie tipadas. */
export async function queryProperties(
  organizationId: string,
  admin: boolean,
  userId: string
): Promise<PropertyRow[]> {
  return getDb()
    .select({
      id: schema.catalogProduct.id,
      name: schema.catalogProduct.name,
      type: sql<string>`coalesce(
        nullif(${schema.catalogProduct.caracteristicas}->>'Subtipo', ''),
        nullif(${schema.catalogProduct.caracteristicas}->>'Tipo de propiedad', ''),
        ${schema.catalogProduct.tipo}
      )`,
      zone: schema.catalogProduct.zone,
      surfaceM2: schema.catalogProduct.surfaceM2,
      operation: schema.catalogProduct.operation,
      priceCents: schema.catalogProduct.price,
      status: schema.catalogProduct.estado,
      createdAt: schema.catalogProduct.createdAt,
    })
    .from(schema.catalogProduct)
    .where(and(
      scoped(schema.catalogProduct.organizationId, organizationId),
      admin ? undefined : eq(schema.catalogProduct.assignedUserId, userId)
    ))
    .limit(ROW_LIMIT);
}

/** Fase 3 — ofertas aceptadas con costo directo acumulado de la propiedad. */
export async function queryClosedOffers(
  organizationId: string,
  admin: boolean,
  userId: string
): Promise<ClosedOfferRow[]> {
  const directCost = sql<number>`coalesce((
    select sum(pcl.quantity * pcl.unit_price_cents)
    from "product_cost_line" pcl
    where pcl.organization_id = "catalog_product".organization_id
      and pcl.product_id = "catalog_product".id
  ), 0)::int`;
  return getDb()
    .select({
      offerId: schema.propertyOffer.id,
      propertyId: schema.propertyOffer.propertyId,
      propertyName: schema.catalogProduct.name,
      type: schema.catalogProduct.tipo,
      zone: schema.catalogProduct.zone,
      askingCents: schema.propertyOffer.askingPriceCents,
      closedCents: schema.propertyOffer.closedPriceCents,
      closedAt: schema.propertyOffer.closedAt,
      rateBps: schema.catalogProduct.commissionRateBps,
      directCostCents: directCost,
    })
    .from(schema.propertyOffer)
    .innerJoin(schema.catalogProduct, eq(schema.propertyOffer.propertyId, schema.catalogProduct.id))
    .where(and(
      scoped(schema.propertyOffer.organizationId, organizationId),
      eq(schema.propertyOffer.status, "aceptada"),
      admin ? undefined : eq(schema.catalogProduct.assignedUserId, userId)
    ))
    .limit(ROW_LIMIT);
}

/** Fase 4 — serie mensual de cierres e ingresos para el pronóstico. */
export async function queryMonthlyPerformance(
  organizationId: string,
  admin: boolean,
  userId: string,
  now = new Date()
): Promise<MonthlyPoint[]> {
  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 23, 1));
  const byKey = new Map<string, MonthlyPoint>();
  const add = (ownerId: string | null, month: string, patch: Partial<MonthlyPoint>) => {
    const key = `${ownerId ?? "equipo"}|${month}`;
    const point = byKey.get(key) ?? { month, userId: ownerId, wins: 0, revenueCents: 0, leads: 0, visits: 0 };
    point.wins += patch.wins ?? 0;
    point.revenueCents += patch.revenueCents ?? 0;
    point.leads += patch.leads ?? 0;
    point.visits += patch.visits ?? 0;
    byKey.set(key, point);
  };
  const leads = await getDb().select({
    createdAt: schema.lead.createdAt,
    assignedUserId: schema.contact.assignedUserId,
  }).from(schema.lead)
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .where(and(
      scoped(schema.lead.organizationId, organizationId),
      gte(schema.lead.createdAt, cutoff),
      admin ? undefined : eq(schema.contact.assignedUserId, userId)
    )).limit(ROW_LIMIT);
  for (const lead of leads) {
    const month = lead.createdAt.toISOString().slice(0, 7);
    if (lead.assignedUserId) add(lead.assignedUserId, month, { leads: 1 });
    add(null, month, { leads: 1 });
  }

  const closes = await getDb().select({
    leadId: schema.leadStageEvent.leadId,
    occurredAt: schema.leadStageEvent.occurredAt,
    amountCents: schema.lead.amountCents,
    assignedUserId: schema.contact.assignedUserId,
  }).from(schema.leadStageEvent)
    .innerJoin(schema.lead, eq(schema.leadStageEvent.leadId, schema.lead.id))
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .where(and(
      scoped(schema.leadStageEvent.organizationId, organizationId),
      eq(schema.leadStageEvent.toStageKind, "won"),
      gte(schema.leadStageEvent.occurredAt, cutoff),
      admin ? undefined : eq(schema.contact.assignedUserId, userId)
    )).orderBy(asc(schema.leadStageEvent.occurredAt)).limit(ROW_LIMIT);
  const closed = new Set<string>();
  for (const close of closes) {
    if (closed.has(close.leadId)) continue;
    closed.add(close.leadId);
    const month = close.occurredAt.toISOString().slice(0, 7);
    if (close.assignedUserId) add(close.assignedUserId, month, { wins: 1, revenueCents: close.amountCents ?? 0 });
    add(null, month, { wins: 1, revenueCents: close.amountCents ?? 0 });
  }

  const visits = await getDb().select({
    userId: schema.booking.userId,
    scheduledAt: schema.booking.scheduledAt,
  }).from(schema.booking)
    .where(and(
      scoped(schema.booking.organizationId, organizationId),
      eq(schema.booking.activityType, "visita"),
      eq(schema.booking.status, "realizada"),
      gte(schema.booking.scheduledAt, cutoff),
      admin ? undefined : eq(schema.booking.userId, userId)
    )).limit(ROW_LIMIT);
  for (const visit of visits) {
    const month = visit.scheduledAt.toISOString().slice(0, 7);
    if (visit.userId) add(visit.userId, month, { visits: 1 });
    add(null, month, { visits: 1 });
  }
  return [...byKey.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** Fase 4 — metas de equipo y por asesor. Un asesor ve la meta de equipo y la suya. */
export async function queryTargets(
  organizationId: string,
  admin: boolean,
  userId: string
): Promise<TargetRow[]> {
  return getDb()
    .select({
      userId: schema.analyticsTarget.userId,
      month: schema.analyticsTarget.month,
      targetCents: schema.analyticsTarget.targetCents,
    })
    .from(schema.analyticsTarget)
    .where(and(
      scoped(schema.analyticsTarget.organizationId, organizationId),
      admin ? undefined : or(isNull(schema.analyticsTarget.userId), eq(schema.analyticsTarget.userId, userId))
    ))
    .limit(ROW_LIMIT);
}

/** Fase 5 — factores observables del lead para la puntuación. */
export async function queryLeadFeatures(
  organizationId: string,
  window: Window,
  admin: boolean,
  userId: string
): Promise<LeadFeatureRow[]> {
  const stageCount = sql<number>`(select count(*)::int from "lead_stage_event" e where e.organization_id = "lead".organization_id and e.lead_id = "lead".id)`;
  const visitCount = sql<number>`(select count(*)::int from "booking" b where b.organization_id = "lead".organization_id and b.lead_id = "lead".id and b.activity_type = 'visita')`;
  const offerCount = sql<number>`(select count(*)::int from "property_offer" po where po.organization_id = "lead".organization_id and po.contact_id = "lead".contact_id)`;
  const responseMinutes = sql<number | null>`(
    select extract(epoch from (c.first_response_at - c.first_inbound_at)) / 60
    from "conversation" c
    where c.organization_id = "lead".organization_id
      and c.contact_id = "lead".contact_id
      and c.first_response_at is not null
      and c.first_inbound_at is not null
    order by c.first_response_at asc
    limit 1
  )::float8`;
  const channel = sql<string | null>`(
    select c.channel from "conversation" c
    where c.organization_id = "lead".organization_id
      and c.contact_id = "lead".contact_id and c.is_test = false
    order by c.created_at asc limit 1
  )`;
  return getDb()
    .select({
      leadId: schema.lead.id,
      contactId: schema.lead.contactId,
      source: schema.contact.source,
      channel,
      createdAt: schema.lead.createdAt,
      firstResponseMinutes: responseMinutes,
      stageEvents: stageCount,
      hasVisit: sql<boolean>`${visitCount} > 0`,
      hasOffer: sql<boolean>`${offerCount} > 0`,
      amountCents: schema.lead.amountCents,
      won: sql<boolean>`exists (select 1 from "lead_stage_event" e where e.organization_id = "lead".organization_id and e.lead_id = "lead".id and e.to_stage_kind = 'won')`,
      rateBps: schema.contact.commissionRateBps,
    })
    .from(schema.lead)
    .innerJoin(schema.contact, eq(schema.lead.contactId, schema.contact.id))
    .where(and(
      scoped(schema.lead.organizationId, organizationId),
      gte(schema.lead.createdAt, window.from),
      lt(schema.lead.createdAt, window.to),
      admin ? undefined : eq(schema.contact.assignedUserId, userId)
    ))
    .limit(ROW_LIMIT);
}

/** Fase 6 — asignaciones y resultados de experimentos. */
export async function queryExperimentAssignments(
  organizationId: string,
  admin: boolean,
  userId: string
): Promise<ExperimentAssignmentRow[]> {
  const rows = await getDb()
    .select({
      experimentId: schema.analyticsExperiment.id,
      experimentName: schema.analyticsExperiment.name,
      metric: schema.analyticsExperiment.metric,
      variantId: schema.analyticsExperimentVariant.id,
      label: schema.analyticsExperimentVariant.label,
      isControl: schema.analyticsExperimentVariant.isControl,
      config: schema.analyticsExperimentVariant.config,
      entityId: schema.analyticsExperimentAssignment.entityId,
      outcome: schema.analyticsExperimentAssignment.outcome,
      outcomeCents: schema.analyticsExperimentAssignment.outcomeCents,
    })
    .from(schema.analyticsExperimentVariant)
    .innerJoin(schema.analyticsExperiment, eq(schema.analyticsExperimentVariant.experimentId, schema.analyticsExperiment.id))
    .leftJoin(schema.analyticsExperimentAssignment, eq(schema.analyticsExperimentAssignment.variantId, schema.analyticsExperimentVariant.id))
    .where(and(
      scoped(schema.analyticsExperimentVariant.organizationId, organizationId),
      admin ? undefined : eq(schema.analyticsExperiment.createdBy, userId)
    ))
    .limit(ROW_LIMIT);
  return rows.map((row) => ({ ...row, config: (row.config ?? {}) as Record<string, unknown> }));
}

/** Fase 7 — conteos de campos vacíos y duplicados para calidad de datos. */
export async function queryQualityCounts(organizationId: string, admin: boolean): Promise<Array<{
  field: string; missing: number; total: number; duplicates: number;
}>> {
  if (!admin) return [];
  const [row] = await getDb().select({
    contacts: sql<number>`count(*)::int`,
    missingSource: sql<number>`count(*) filter (where ${schema.contact.source} is null and ${schema.contact.acquisitionChannelId} is null)::int`,
    missingAssigned: sql<number>`count(*) filter (where ${schema.contact.assignedUserId} is null)::int`,
    properties: sql<number>`(select count(*)::int from ${schema.catalogProduct} where ${schema.catalogProduct.organizationId} = ${organizationId})`,
    missingZone: sql<number>`(select count(*) filter (where ${schema.catalogProduct.zone} is null)::int from ${schema.catalogProduct} where ${schema.catalogProduct.organizationId} = ${organizationId})`,
    missingSurface: sql<number>`(select count(*) filter (where ${schema.catalogProduct.surfaceM2} is null)::int from ${schema.catalogProduct} where ${schema.catalogProduct.organizationId} = ${organizationId})`,
    duplicateIdentities: sql<number>`(select coalesce(sum(n - 1), 0)::int from (select count(*) as n from ${schema.contact} where ${schema.contact.organizationId} = ${organizationId} group by ${schema.contact.channel}, ${schema.contact.waIdentity} having count(*) > 1) d)`,
  }).from(schema.contact).where(scoped(schema.contact.organizationId, organizationId));
  return [
    { field: "contact.source", missing: row?.missingSource ?? 0, total: row?.contacts ?? 0, duplicates: 0 },
    { field: "contact.assigned_user_id", missing: row?.missingAssigned ?? 0, total: row?.contacts ?? 0, duplicates: 0 },
    { field: "catalog_product.zone", missing: row?.missingZone ?? 0, total: row?.properties ?? 0, duplicates: 0 },
    { field: "catalog_product.surface_m2", missing: row?.missingSurface ?? 0, total: row?.properties ?? 0, duplicates: 0 },
    { field: "contact.wa_identity", missing: 0, total: row?.contacts ?? 0, duplicates: row?.duplicateIdentities ?? 0 },
  ];
}

export async function queryPredictionLogs(
  organizationId: string,
  admin: boolean
): Promise<Array<{ predictedAt: Date; predictedProbability: number | null; outcome: boolean | null }>> {
  if (!admin) return [];
  const rows = await getDb().select({
    predictedAt: schema.analyticsPredictionLog.predictedAt,
    predictedProbability: schema.analyticsPredictionLog.predictedProbability,
    outcome: schema.analyticsPredictionLog.outcome,
  }).from(schema.analyticsPredictionLog)
    .where(scoped(schema.analyticsPredictionLog.organizationId, organizationId))
    .limit(ROW_LIMIT);
  return rows.map((row) => ({
    ...row,
    predictedProbability: row.predictedProbability == null ? null : Number(row.predictedProbability),
  }));
}

export async function queryModelVersions(organizationId: string, admin: boolean): Promise<ModelVersionRow[]> {
  if (!admin) return [];
  const rows = await getDb().select({
    id: schema.analyticsModelVersion.id,
    name: schema.analyticsModelVersion.name,
    version: schema.analyticsModelVersion.version,
    status: schema.analyticsModelVersion.status,
    trainedAt: schema.analyticsModelVersion.trainedAt,
    metrics: schema.analyticsModelVersion.metrics,
  }).from(schema.analyticsModelVersion)
    .where(scoped(schema.analyticsModelVersion.organizationId, organizationId))
    .limit(ROW_LIMIT);
  return rows.map((row) => ({
    ...row,
    trainedAt: row.trainedAt ? row.trainedAt.toISOString() : null,
    metrics: (row.metrics ?? {}) as Record<string, unknown>,
  }));
}

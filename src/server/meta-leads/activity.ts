import { and, count, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

export type MetaLeadActivity = {
  received: number;
  waiting: number;
  sent: number;
  rejected: number;
  recent: {
    id: string;
    contactId: string | null;
    name: string | null;
    campaign: string | null;
    form: string | null;
    submittedAt: string;
    isTest: boolean;
    error: string | null;
    events: { name: string; status: string; error: string | null }[];
  }[];
};

/** Lo último recibido y qué se le reportó a Meta de cada uno. */
export async function getMetaLeadActivity(organizationId: string): Promise<MetaLeadActivity> {
  const db = getDb();
  const [leadCounts, eventCounts, leads] = await Promise.all([
    db.select({ status: schema.metaFormLead.status, total: count() })
      .from(schema.metaFormLead)
      .where(scoped(schema.metaFormLead.organizationId, organizationId))
      .groupBy(schema.metaFormLead.status),
    db.select({ status: schema.metaLeadEvent.status, total: count() })
      .from(schema.metaLeadEvent)
      .where(scoped(schema.metaLeadEvent.organizationId, organizationId))
      .groupBy(schema.metaLeadEvent.status),
    db.select({ lead: schema.metaFormLead, name: schema.contact.name })
      .from(schema.metaFormLead)
      .leftJoin(schema.contact, and(
        eq(schema.contact.id, schema.metaFormLead.contactId),
        eq(schema.contact.organizationId, organizationId)
      ))
      .where(scoped(schema.metaFormLead.organizationId, organizationId))
      .orderBy(desc(schema.metaFormLead.submittedAt))
      .limit(10),
  ]);
  const events = leads.length > 0 ? await db
    .select()
    .from(schema.metaLeadEvent)
    .where(scoped(schema.metaLeadEvent.organizationId, organizationId, inArray(schema.metaLeadEvent.formLeadId, leads.map((row) => row.lead.id)))) : [];
  const total = (rows: { status: string; total: number }[], status: string) => rows.find((row) => row.status === status)?.total ?? 0;

  return {
    received: total(leadCounts, "imported"),
    waiting: total(leadCounts, "pending"),
    sent: total(eventCounts, "sent"),
    rejected: total(eventCounts, "failed"),
    recent: leads.map(({ lead, name }) => ({
      id: lead.id,
      contactId: lead.contactId,
      name,
      campaign: lead.campaignName,
      form: lead.formName,
      submittedAt: lead.submittedAt.toISOString(),
      isTest: lead.isTest,
      error: lead.error,
      events: events.filter((event) => event.formLeadId === lead.id)
        .map((event) => ({ name: event.eventName, status: event.status, error: event.error })),
    })),
  };
}

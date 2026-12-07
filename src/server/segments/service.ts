import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { matchesSegment, type SegmentDefinition, type SegmentRow } from "@/lib/segments";

const KEY = "savedSegments";

function parseMetadata(metadata: string | null): Record<string, unknown> {
  if (!metadata) return {};
  try {
    const parsed = JSON.parse(metadata) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function getSavedSegments(organizationId: string): Promise<SegmentDefinition[]> {
  const db = getDb();
  const rows = await db
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const saved = parseMetadata(rows[0]?.metadata ?? null)[KEY];
  if (!Array.isArray(saved)) return [];
  return saved.filter((item): item is SegmentDefinition =>
    typeof item === "object" && item !== null && typeof item.name === "string" && Array.isArray(item.rules)
  );
}

export async function saveSegment(organizationId: string, definition: SegmentDefinition): Promise<SegmentDefinition> {
  const saved = await getSavedSegments(organizationId);
  const id = definition.id ?? `seg_${Date.now().toString(36)}`;
  const next = { ...definition, id };
  const index = saved.findIndex((item) => item.id === id);
  if (index >= 0) saved[index] = next;
  else saved.push(next);
  const db = getDb();
  const rows = await db
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const meta = parseMetadata(rows[0]?.metadata ?? null);
  meta[KEY] = saved.slice(0, 50);
  await db
    .update(schema.organization)
    .set({ metadata: JSON.stringify(meta) })
    .where(eq(schema.organization.id, organizationId));
  return next;
}

export async function deleteSegment(organizationId: string, id: string): Promise<void> {
  const saved = await getSavedSegments(organizationId);
  const meta = parseMetadata((await getDb()
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1))[0]?.metadata ?? null);
  meta[KEY] = saved.filter((item) => item.id !== id);
  await getDb()
    .update(schema.organization)
    .set({ metadata: JSON.stringify(meta) })
    .where(eq(schema.organization.id, organizationId));
}

export async function listSegmentRows(organizationId: string, entity: SegmentDefinition["entity"]): Promise<SegmentRow[]> {
  const db = getDb();
  const leads = await db
    .select({
      contactId: schema.lead.contactId,
      stageName: schema.pipelineStage.name,
      priority: schema.lead.priority,
      amountCents: schema.lead.amountCents,
    })
    .from(schema.lead)
    .innerJoin(schema.pipelineStage, eq(schema.lead.stageId, schema.pipelineStage.id))
    .where(eq(schema.lead.organizationId, organizationId));
  const byContact = new Map(leads.map((lead) => [lead.contactId, lead]));

  const contacts = await db
    .select()
    .from(schema.contact)
    .where(eq(schema.contact.organizationId, organizationId))
    .limit(1000);

  if (entity === "contacts") {
    return contacts.map((contact) => {
      const lead = byContact.get(contact.id);
      return {
        id: contact.id,
        name: contact.name,
        phone: contact.phone,
        estado: contact.customerSince ? "cliente" : "prospecto",
        customerStatus: contact.customerStatus,
        source: contact.source,
        medium: contact.medium,
        priority: lead?.priority ?? null,
        stageName: lead?.stageName ?? null,
        amountCents: lead?.amountCents ?? null,
        assignedUserId: contact.assignedUserId,
        archived: Boolean(contact.archivedAt),
        isDraft: Boolean(contact.isDraft),
      };
    });
  }

  return contacts.flatMap((contact) => {
    const lead = byContact.get(contact.id);
    if (!lead) return [];
    return [{
      id: lead.contactId,
      name: contact.name,
      phone: contact.phone,
      estado: contact.customerSince ? "cliente" : "prospecto",
      customerStatus: contact.customerStatus,
      source: contact.source,
      medium: contact.medium,
      priority: lead.priority,
      stageName: lead.stageName,
      amountCents: lead.amountCents,
      assignedUserId: contact.assignedUserId,
      archived: false,
      isDraft: Boolean(contact.isDraft),
    }];
  });
}

export async function previewSegment(organizationId: string, definition: SegmentDefinition) {
  const rows = await listSegmentRows(organizationId, definition.entity);
  const matched = rows.filter((row) => matchesSegment(row, definition));
  return {
    count: matched.length,
    total: rows.length,
    sample: matched.slice(0, 20).map((row) => ({ id: row.id, name: row.name, stageName: row.stageName })),
  };
}

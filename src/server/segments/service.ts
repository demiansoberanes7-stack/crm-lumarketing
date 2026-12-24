import { toContactType } from "@/lib/contact-type-labels";
import { scoped } from "@/lib/db/tenant";
import { mine } from "@/server/auth/advisor-scope";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import {
  type OrganizationMetadata,
  readOrganizationMetadata,
  updateOrganizationMetadata,
} from "@/server/organization-metadata";
import { matchesSegment, type SegmentDefinition, type SegmentRow } from "@/lib/segments";

const KEY = "savedSegments";

function savedSegments(metadata: OrganizationMetadata | null): SegmentDefinition[] {
  const saved = metadata?.[KEY];
  if (!Array.isArray(saved)) return [];
  return saved.filter((item): item is SegmentDefinition =>
    typeof item === "object" && item !== null && typeof item.name === "string" && Array.isArray(item.rules)
  );
}

export async function getSavedSegments(organizationId: string): Promise<SegmentDefinition[]> {
  return savedSegments(await readOrganizationMetadata(organizationId));
}

const MAX_SEGMENTS = 50;

/** Devuelve `null` si ya no caben más: antes el número 51 se perdía en silencio. */
export async function saveSegment(organizationId: string, definition: SegmentDefinition): Promise<SegmentDefinition | null> {
  const id = definition.id ?? `seg_${randomBytes(6).toString("hex")}`;
  const next = { ...definition, id };
  return updateOrganizationMetadata(organizationId, (meta) => {
    const saved = savedSegments(meta);
    const index = saved.findIndex((item) => item.id === id);
    if (index >= 0) saved[index] = next;
    else if (saved.length >= MAX_SEGMENTS) return null;
    else saved.push(next);
    meta[KEY] = saved;
    return next;
  });
}

export async function deleteSegment(organizationId: string, id: string): Promise<void> {
  await updateOrganizationMetadata(organizationId, (meta) => {
    meta[KEY] = savedSegments(meta).filter((item) => item.id !== id);
  });
}

export async function listSegmentRows(organizationId: string, entity: SegmentDefinition["entity"], advisorId: string | null = null): Promise<SegmentRow[]> {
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
    .where(scoped(schema.contact.organizationId, organizationId, advisorId ? mine.contact(advisorId) : undefined));

  if (entity === "contacts") {
    return contacts.map((contact) => {
      const lead = byContact.get(contact.id);
      return {
        id: contact.id,
        name: contact.name,
        phone: contact.phone,
        estado: toContactType(contact.contactType),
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
      estado: toContactType(contact.contactType),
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

export async function previewSegment(organizationId: string, definition: SegmentDefinition, advisorId: string | null = null) {
  const rows = await listSegmentRows(organizationId, definition.entity, advisorId);
  const matched = rows.filter((row) => matchesSegment(row, definition));
  return {
    count: matched.length,
    total: rows.length,
    sample: matched.slice(0, 20).map((row) => ({ id: row.id, name: row.name, stageName: row.stageName })),
  };
}

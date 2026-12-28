import { toContactType } from "@/lib/contact-type-labels";
import { scoped } from "@/lib/db/tenant";
import { canManageTeam } from "@/lib/auth/team-roles";
import { mine } from "@/server/auth/advisor-scope";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import {
  type OrganizationMetadata,
  readOrganizationMetadata,
  updateOrganizationMetadata,
} from "@/server/organization-metadata";
import { budgetCents } from "@/lib/lead-questions";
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

type Actor = { role: string; userId: string };

/**
 * Los segmentos se comparten, pero solo los cambia quien los guardó o
 * administración. Los antiguos no dicen de quién son: quedan en administración.
 */
function canChangeSegment(actor: Actor, segment: SegmentDefinition): boolean {
  return canManageTeam(actor.role) || segment.createdBy === actor.userId;
}

/** `limit` si ya no caben más: antes el número 51 se perdía en silencio. */
export async function saveSegment(
  organizationId: string,
  definition: SegmentDefinition,
  actor: Actor
): Promise<SegmentDefinition | "limit" | "forbidden"> {
  const id = definition.id ?? `seg_${randomBytes(6).toString("hex")}`;
  return updateOrganizationMetadata(organizationId, (meta) => {
    const saved = savedSegments(meta);
    const index = saved.findIndex((item) => item.id === id);
    const previous = saved[index];
    if (previous && !canChangeSegment(actor, previous)) return "forbidden";
    const next = { ...definition, id, createdBy: previous ? previous.createdBy : actor.userId };
    if (previous) saved[index] = next;
    else if (saved.length >= MAX_SEGMENTS) return "limit";
    else saved.push(next);
    meta[KEY] = saved;
    return next;
  });
}

/** `false` si el segmento es de otra persona. */
export async function deleteSegment(organizationId: string, id: string, actor: Actor): Promise<boolean> {
  return updateOrganizationMetadata(organizationId, (meta) => {
    const saved = savedSegments(meta);
    const target = saved.find((item) => item.id === id);
    if (target && !canChangeSegment(actor, target)) return false;
    meta[KEY] = saved.filter((item) => item.id !== id);
    return true;
  });
}

/** Lo que el prospecto contestó, de la ficha: se lee al calcular, así el segmento siempre está al día. */
function fichaFacts(ficha: unknown) {
  const data = (ficha && typeof ficha === "object" ? ficha : {}) as Record<string, unknown>;
  const text = (key: string) => (typeof data[key] === "string" && data[key] ? (data[key] as string) : null);
  return {
    operacion: text("operacion"), tipoInmueble: text("tipo_inmueble"), zona: text("zona_interes"), presupuesto: budgetCents(data.presupuesto),
    formaPago: text("forma_pago"), tipoCredito: text("tipo_credito"), plazo: text("plazo"), campana: text("campaña"),
  };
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

  const visits = await db.selectDistinct({ contactId: schema.booking.contactId }).from(schema.booking)
    .where(scoped(schema.booking.organizationId, organizationId, eq(schema.booking.status, "realizada"), eq(schema.booking.isTest, false)));
  const visited = new Set(visits.map((row) => row.contactId));
  const answers = (contact: { id: string; ficha: unknown }) => ({ ...fichaFacts(contact.ficha), visited: visited.has(contact.id) });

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
        ...answers(contact),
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
      ...answers(contact),
    }];
  });
}

/** Contactos que hoy cumplen un segmento guardado. */
export async function segmentContactIds(organizationId: string, definition: SegmentDefinition, advisorId: string | null = null): Promise<string[]> {
  const rows = await listSegmentRows(organizationId, definition.entity, advisorId);
  return rows.filter((row) => matchesSegment(row, definition)).map((row) => row.id);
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

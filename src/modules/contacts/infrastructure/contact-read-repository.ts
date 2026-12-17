import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { descNullsLast } from "@/lib/db/order";
import { scoped } from "@/lib/db/tenant";
import { ensureReadSchema } from "@/server/read-schema";
import type { ContactRecord, ContactStageRow } from "@/modules/contacts/domain/contact-record";

/**
 * Persistencia de lectura de contactos. Toda consulta pasa por `scoped()`:
 * el `organizationId` lo aporta el contexto de aplicación, nunca el cliente.
 * Las filas del ORM se mapean al DTO de dominio antes de salir del módulo.
 */

type ContactRowDb = typeof schema.contact.$inferSelect;

export function toContactRecord(row: ContactRowDb): ContactRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    channel: row.channel,
    waIdentity: row.waIdentity,
    phone: row.phone,
    waUserId: row.waUserId,
    name: row.name,
    nameSource: row.nameSource,
    createdBy: row.createdBy,
    assignedAt: row.assignedAt,
    assignedUserId: row.assignedUserId,
    notes: row.notes,
    rfc: row.rfc,
    address: row.address,
    birthDate: row.birthDate,
    birthPlace: row.birthPlace,
    occupation: row.occupation,
    maritalStatus: row.maritalStatus,
    ficha: row.ficha,
    source: row.source,
    email: row.email,
    creditType: row.creditType,
    budget: row.budget,
    zoneOfInterest: row.zoneOfInterest,
    purchaseProduct: row.purchaseProduct,
    purchaseDate: row.purchaseDate,
    purchaseAmountCents: row.purchaseAmountCents,
    medium: row.medium,
    mediumDetail: row.mediumDetail,
    customerSince: row.customerSince,
    customerStatus: row.customerStatus,
    isDraft: row.isDraft,
    commissionRateBps: row.commissionRateBps,
    acquisitionChannelId: row.acquisitionChannelId,
    waMarketingOptInAt: row.waMarketingOptInAt,
    waMarketingOptInSource: row.waMarketingOptInSource,
    waMarketingOptInBy: row.waMarketingOptInBy,
    archivedAt: row.archivedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export type { ContactRecord };

export async function findContactById(
  organizationId: string,
  contactId: string
): Promise<ContactRecord | null> {
  await ensureReadSchema();
  const rows = await getDb()
    .select()
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        organizationId,
        eq(schema.contact.id, contactId)
      )
    )
    .limit(1);
  const row = rows[0];
  return row ? toContactRecord(row) : null;
}

/** Etapa actual del lead principal del contacto (si existe). */
export async function findContactStage(
  organizationId: string,
  contactId: string
): Promise<ContactStageRow | null> {
  const rows = await getDb()
    .select({ stage: schema.pipelineStage, lead: schema.lead })
    .from(schema.lead)
    .innerJoin(
      schema.pipelineStage,
      eq(schema.lead.stageId, schema.pipelineStage.id)
    )
    .where(
      scoped(
        schema.lead.organizationId,
        organizationId,
        and(
          eq(schema.lead.contactId, contactId),
          isNull(schema.lead.archivedAt)
        )
      )
    )
    // Multi-oportunidad: el contacto puede tener varias. Las rutas 1:1 (UI,
    // bot, agenda) operan sobre la principal y, de igual, la más activa.
    .orderBy(desc(schema.lead.isPrimary), descNullsLast(schema.lead.lastActivityAt))
    .limit(1);
  const found = rows[0];
  if (!found) return null;
  return {
    stage: {
      id: found.stage.id,
      name: found.stage.name,
      position: found.stage.position,
      kind: found.stage.kind,
    },
    lead: {
      id: found.lead.id,
      priority: (found.lead.priority as "alta" | "media" | "baja" | null) ?? null,
      amountCents: found.lead.amountCents,
      isPrimary: found.lead.isPrimary,
    },
  };
}

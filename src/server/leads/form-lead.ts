import { inArray, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { MediumValue } from "@/lib/contact-medium";
import type { ParsedFormLead } from "@/lib/meta-form-lead";
import { recordFormTouch, type PlatformFacts } from "@/server/attribution/touch";
import { upsertFicha } from "@/server/bot/ficha";
import { createContact } from "@/server/contacts";
import { applyRulePriority, distributeContact } from "@/server/distribution/assign";
import { createLeadForContact } from "@/server/inbox/lead-activity";

export type FormLeadInput = {
  lead: ParsedFormLead;
  medium: MediumValue;
  mediumDetail?: string;
  source: string;
  channel: "meta_ads" | "google_ads";
  campaignName: string | null;
  /** Números de campaña, anuncio y formulario que entregó la plataforma. */
  facts?: Omit<PlatformFacts, "platform"> & { adSetName?: string | null; clickId?: string | null };
  submittedAt: Date;
  distribute: boolean;
  /** Fijo por envío cuando el proveedor puede repetirlo; sin él, uno nuevo. */
  noteId?: string;
};

/**
 * Alta de quien llenó un formulario de anuncios, venga de Meta o de Google. Un
 * teléfono conocido no se duplica: suma la nota y reabre su oportunidad.
 */
export async function admitFormLead(organizationId: string, input: FormLeadInput): Promise<string> {
  const db = getDb();
  const { lead } = input;
  const C = schema.contact;

  // Una ficha antigua pudo guardarse sin el 52.
  const identities = lead.phone ? [lead.phone, ...(lead.phone.startsWith("52") ? [lead.phone.slice(2)] : [])] : [];
  const [known] = identities.length > 0 ? await db
    .select({ id: C.id })
    .from(C)
    .where(scoped(C.organizationId, organizationId, eq(C.channel, "whatsapp"), inArray(C.waIdentity, identities)))
    .limit(1) : [];

  let contactId = known?.id;
  if (!contactId) {
    const created = await createContact({
      organizationId,
      actorUserId: null,
      name: lead.name,
      phone: lead.phone ?? undefined,
      source: "anuncio",
      medium: input.medium,
      mediumDetail: input.mediumDetail,
      // Sin teléfono entra como borrador, para completarlo a mano.
      isDraft: !lead.phone,
    });
    if (!created.ok) throw new Error(created.message);
    contactId = created.contact.id;
    await upsertFicha({ organizationId, contactId, ficha: lead.ficha });
  } else {
    // El formulario es público: no cambia los datos de quien ya existe.
    await db.update(C).set({ archivedAt: null, updatedAt: new Date() }).where(scoped(C.organizationId, organizationId, eq(C.id, contactId)));
    await createLeadForContact({ organizationId, contactId, source: "sistema", actorUserId: null, at: new Date() });
  }
  await db.insert(schema.contactNote).values({
    id: input.noteId ?? newId("contactNote"), organizationId, contactId, body: lead.note, source: "web", createdBy: null,
  }).onConflictDoNothing();
  if (input.distribute) {
    if (!known) await applyRulePriority(organizationId, contactId, lead.ficha);
    await distributeContact(organizationId, contactId, "formularios");
  }
  await recordFormTouch({ organizationId, contactId, source: input.source, channel: input.channel, campaignName: input.campaignName, facts: input.facts, isNew: !known, occurredAt: input.submittedAt });
  return contactId;
}

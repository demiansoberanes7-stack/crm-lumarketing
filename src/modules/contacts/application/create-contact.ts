import type { BusinessContext } from "@/lib/tenant/context";
import { newId } from "@/lib/db/ids";
import { createBusinessEvent } from "@/lib/events/business";
import { currentDiagnosticCorrelationId } from "@/server/diagnostics/context";
import type { ContactSourceValue } from "./contact-inputs";
import {
  normalizeContactMedium,
  normalizeContactPhoneForSave,
  validateContactName,
} from "@/modules/contacts/domain/contact-rules";
import { contactEffects } from "@/modules/contacts/infrastructure/contact-effects";
import {
  contactRepository,
  insertAssignmentHistory,
  insertNote,
} from "@/modules/contacts/infrastructure/contact-write-repository";
import { serializeContact } from "./serialize-contact";

/**
 * Alta de contacto compartida por API e MCP: valida, normaliza identidad,
 * crea lead en la primera etapa, publica webhook y auditoría. Nada de registros
 * huérfanos cuando se captura desde un cerebro externo.
 */
export type CreateContactUseCaseInput = {
  name?: string;
  phone?: string;
  notes?: string;
  source?: ContactSourceValue;
  email?: string | null;
  creditType?: string | null;
  budget?: string | null;
  zoneOfInterest?: string | null;
  referredByContactId?: string | null;
  medium?: unknown;
  mediumDetail?: unknown;
  stageId?: string;
  isCustomer?: boolean;
  isDraft?: boolean;
  assignedUserId?: string | null;
};

export type CreateContactResult =
  | {
      ok: true;
      contact: ReturnType<typeof serializeContact>;
      lead: { id: string } | null;
      draft?: boolean;
    }
  | {
      ok: false;
      code: "medium" | "duplicate" | "no_stage" | "pipeline" | "member" | "referrer" | "phone" | "name";
      message: string;
      contact?: { id: string; name: string } | null;
    };

export async function createContact(
  ctx: BusinessContext,
  input: CreateContactUseCaseInput
): Promise<CreateContactResult> {
  const draft = Boolean(input.isDraft);
  const nameRule = validateContactName(input.name ?? "", draft);
  if (!nameRule.ok) return nameRule;
  const name = nameRule.name;
  const medium = normalizeContactMedium(
    input.medium ?? null,
    input.mediumDetail ?? null,
    draft
  );
  if (!medium.ok) return medium;
  try {
    await contactEffects.validateMember(ctx.organizationId, input.assignedUserId);
  } catch {
    return { ok: false, code: "member", message: "El responsable debe pertenecer a este equipo." };
  }
  if (input.referredByContactId) {
    const referrer = await contactRepository.findById(ctx.organizationId, input.referredByContactId);
    if (!referrer) return { ok: false, code: "referrer", message: "El contacto referente debe pertenecer a este negocio." };
  }

  const phoneRule = normalizeContactPhoneForSave(input.phone, draft);
  if (!phoneRule.ok) return phoneRule;
  const { phone } = phoneRule;
  const contactId = newId("contact");
  const storedName = name || `Borrador ${new Date().toLocaleDateString("es-MX")}`;
  const createdEvent = createBusinessEvent({
    type: "contact.created",
    organizationId: ctx.organizationId,
    source: "user",
    correlationId: currentDiagnosticCorrelationId() ?? null,
    payload: {
      contactId,
      name: storedName,
      phone,
      source: input.source ?? null,
      actorUserId: ctx.userId,
    },
  });
  const { contact: existingContact } = await contactRepository.insert({
    id: contactId,
    organizationId: ctx.organizationId,
    name: storedName,
    assignedUserId: input.assignedUserId ?? null,
    assignedAt: input.assignedUserId ? new Date() : null,
    createdBy: ctx.userId,
    phone,
    waIdentity: phone ?? `draft:${contactId}`,
    notes: input.notes ?? null,
    source: input.source ?? null,
    email: input.email ?? null,
    creditType: input.creditType ?? null,
    budget: input.budget ?? null,
    zoneOfInterest: input.zoneOfInterest ?? null,
    referredByContactId: input.referredByContactId ?? null,
    medium: medium.medium,
    mediumDetail: medium.mediumDetail,
    customerSince: input.isCustomer ? new Date() : null,
    customerStatus: input.isCustomer ? "activo" : null,
    isDraft: draft,
  }, { event: createdEvent, aggregate: { type: "contact", id: contactId } });
  if (!existingContact) {
    const previo = phone ? await contactRepository.findByWaIdentity(ctx.organizationId, phone) : null;
    return {
      ok: false,
      code: "duplicate",
      message: "Ya existe un contacto con ese teléfono",
      contact: previo ?? null,
    };
  }

  if (input.assignedUserId) {
    await insertAssignmentHistory({
      organizationId: ctx.organizationId,
      contactId: existingContact.id,
      previousUserId: null,
      assignedUserId: input.assignedUserId,
      changedBy: ctx.userId,
      reason: "creation",
    });
  }

  if (draft) {
    if (input.notes?.trim()) {
      await insertNote({
        organizationId: ctx.organizationId,
        contactId: existingContact.id,
        body: input.notes,
        source: "manual",
        createdBy: ctx.userId,
      });
    }
    await contactEffects.audit({
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "contact.created",
      resourceId: existingContact.id,
      metadata: { draft: true },
    });
    return { ok: true, contact: serializeContact(existingContact), lead: null, draft: true };
  }

  const pipeline = input.isCustomer ? "clientes" : "prospectos";
  const stage = input.stageId ? null : await contactEffects.firstStage(ctx.organizationId, pipeline);
  const stageId = input.stageId ?? stage?.id;
  if (!stageId) {
    await contactRepository.deleteById(ctx.organizationId, existingContact.id);
    return { ok: false, code: "no_stage", message: "El tablero no tiene etapas abiertas donde colocar al cliente" };
  }

  const lead = await contactEffects.createLead({
    organizationId: ctx.organizationId,
    contactId: existingContact.id,
    stageId,
    source: "dueno",
    actorUserId: ctx.userId,
  });
  if (!lead || "blocked" in lead) {
    await contactRepository.deleteById(ctx.organizationId, existingContact.id);
    return {
      ok: false,
      code: "pipeline",
      message: "Este contacto ya está asignado a otro pipeline personalizado.",
    };
  }

  if (input.notes?.trim()) {
    await insertNote({
      organizationId: ctx.organizationId,
      contactId: existingContact.id,
      body: input.notes,
      source: "manual",
      createdBy: ctx.userId,
    });
  }

  contactEffects.publishContactCreated(ctx.organizationId, {
    contact: {
      id: existingContact.id,
      name: existingContact.name,
      phone: existingContact.phone,
    },
    lead: { id: lead.id },
  });

  await contactEffects.audit({
    organizationId: ctx.organizationId,
    actorUserId: ctx.userId,
    action: "contact.created",
    resourceId: existingContact.id,
    metadata: { draft: false, leadId: lead.id },
  });

  return {
    ok: true,
    contact: serializeContact(existingContact),
    lead: { id: lead.id },
  };
}

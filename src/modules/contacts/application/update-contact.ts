import type { BusinessContext } from "@/lib/tenant/context";
import {
  normalizeContactMedium,
  normalizeDraftCompletionPhone,
  pipelineForContact,
} from "@/modules/contacts/domain/contact-rules";
import { normalizeMx } from "@/modules/contacts/domain/phone";
import { contactEffects } from "@/modules/contacts/infrastructure/contact-effects";
import { contactRepository } from "@/modules/contacts/infrastructure/contact-write-repository";
import type { ContactSourceValue } from "./contact-inputs";
import type { PriorityValue } from "@/lib/types";
import { serializeContact } from "./serialize-contact";

export type UpdateContactUseCaseInput = {
  contactId: string;
  name?: string;
  phone?: string | null;
  notes?: string | null;
  rfc?: string | null;
  address?: string | null;
  birthDate?: string | null;
  birthPlace?: string | null;
  occupation?: string | null;
  maritalStatus?: string | null;
  archived?: boolean;
  ficha?: Record<string, unknown>;
  medium?: unknown;
  mediumDetail?: unknown;
  source?: ContactSourceValue | null;
  purchaseProduct?: string | null;
  purchaseDate?: string | null;
  purchaseAmountCents?: number | null;
  waMarketingOptIn?: boolean;
  isCustomer?: boolean;
  isDraft?: boolean;
  assignedUserId?: string | null;
  amountCents?: number | null;
  priority?: PriorityValue | null;
  customerStatus?: "activo" | "pausado" | "cerrado" | "perdido" | null;
  commissionRateBps?: number | null;
};

export type UpdateContactResult =
  | { ok: true; contact: ReturnType<typeof serializeContact> }
  | { ok: false; code: "not_found" | "medium" | "member" | "phone" | "no_stage" | "duplicate"; message: string };

export async function updateContact(
  ctx: BusinessContext,
  input: UpdateContactUseCaseInput
): Promise<UpdateContactResult> {
  const current = await contactRepository.findById(ctx.organizationId, input.contactId);
  if (!current) {
    return { ok: false, code: "not_found", message: "Contacto no encontrado" };
  }
  if (input.assignedUserId !== undefined) {
    try {
      await contactEffects.validateMember(ctx.organizationId, input.assignedUserId);
    } catch {
      return { ok: false, code: "member", message: "El responsable debe pertenecer a este equipo." };
    }
  }

  let draftStageId: string | null = null;
  if (current.isDraft && input.isDraft === false) {
    const phoneRule = normalizeDraftCompletionPhone(input.phone ?? current.phone ?? "");
    if (!phoneRule.ok) return { ok: false, code: "phone", message: phoneRule.message };
    const pipeline = pipelineForContact(input.isCustomer ?? Boolean(current.customerSince));
    const stage = await contactEffects.firstStage(ctx.organizationId, pipeline);
    if (!stage) {
      return { ok: false, code: "no_stage", message: "El tablero no tiene una etapa inicial disponible." };
    }
    const phone = phoneRule.phone;
    const duplicate = await contactRepository.findDuplicateForCompletion(
      ctx.organizationId,
      current.channel,
      phone,
      current.id
    );
    if (duplicate) {
      return { ok: false, code: "duplicate", message: "Ya existe un contacto con ese teléfono." };
    }
    const existingStage = await contactRepository.findStage(ctx.organizationId, input.contactId);
    if (!existingStage) draftStageId = stage.id;
  }

  if (input.ficha !== undefined) {
    const res = await contactEffects.upsertFicha({
      organizationId: ctx.organizationId,
      contactId: input.contactId,
      ficha: input.ficha,
    });
    if (!res) {
      return { ok: false, code: "not_found", message: "Contacto no encontrado" };
    }
  }

  const set: Record<string, unknown> = { updatedAt: new Date() };

  const mediumTocado =
    input.medium !== undefined || input.mediumDetail !== undefined;
  if (mediumTocado) {
    const medium = normalizeContactMedium(
      input.medium ?? null,
      input.mediumDetail ?? null,
      input.isDraft === true
    );
    if (!medium.ok) return { ok: false, code: "medium", message: medium.message };
    set.medium = medium.medium;
    set.mediumDetail = medium.mediumDetail;
  }
  if (input.name !== undefined) {
    set.name = input.name;
    set.nameSource = "manual";
  }
  const assignmentChanged =
    input.assignedUserId !== undefined && input.assignedUserId !== current.assignedUserId;
  if (input.assignedUserId !== undefined) {
    set.assignedUserId = input.assignedUserId;
    if (assignmentChanged) set.assignedAt = input.assignedUserId ? new Date() : null;
  }
  if (input.phone !== undefined) {
    // Normaliza al formato canónico (solo dígitos + 521→52): es el mismo
    // formato con el que la ingesta guarda `phone`/`wa_identity`.
    const phoneValue = input.phone ? normalizeMx(input.phone.replace(/\D/g, "")) : null;
    set.phone = phoneValue;
    if (phoneValue && current.channel === "whatsapp" && (current.isDraft || !current.waIdentity.includes(":"))) {
      set.waIdentity = phoneValue;
    }
  }
  if (input.notes !== undefined) set.notes = input.notes;
  if (input.rfc !== undefined) set.rfc = input.rfc || null;
  if (input.address !== undefined) set.address = input.address || null;
  if (input.birthDate !== undefined) set.birthDate = input.birthDate || null;
  if (input.birthPlace !== undefined) set.birthPlace = input.birthPlace || null;
  if (input.occupation !== undefined) set.occupation = input.occupation || null;
  if (input.maritalStatus !== undefined) set.maritalStatus = input.maritalStatus || null;
  if (input.archived !== undefined) {
    set.archivedAt = input.archived ? new Date() : null;
  }
  if (input.source !== undefined) set.source = input.source;
  // El detalle de compra solo aplica a la fuente "Compra": cambiar la fuente a
  // otro valor borra el rastro para que la ficha no muestre una compra que ya
  // no es la fuente de este contacto.
  const fuenteEsCompra =
    input.source !== undefined
      ? input.source === "compra"
      : current.source === "compra";
  if (fuenteEsCompra) {
    if (input.purchaseProduct !== undefined) set.purchaseProduct = input.purchaseProduct;
    if (input.purchaseDate !== undefined) {
      set.purchaseDate = input.purchaseDate ? new Date(input.purchaseDate) : null;
    }
    if (input.purchaseAmountCents !== undefined) {
      set.purchaseAmountCents = input.purchaseAmountCents;
    }
  } else if (input.source !== undefined) {
    set.purchaseProduct = null;
    set.purchaseDate = null;
    set.purchaseAmountCents = null;
  }
  if (input.waMarketingOptIn !== undefined) {
    set.waMarketingOptInAt = input.waMarketingOptIn ? new Date() : null;
    set.waMarketingOptInSource = input.waMarketingOptIn ? "operador" : null;
  }
  if (input.isCustomer !== undefined) {
    const next = input.isCustomer ? (current.customerSince ?? new Date()) : null;
    if (next !== current.customerSince) set.customerSince = next;
    if (input.isCustomer && !current.customerStatus) set.customerStatus = "activo";
    if (!input.isCustomer) set.customerStatus = null;
  }
  if (input.customerStatus !== undefined) set.customerStatus = input.customerStatus;
  if (input.commissionRateBps !== undefined) set.commissionRateBps = input.commissionRateBps;
  if (input.isDraft !== undefined) set.isDraft = input.isDraft;

  const now = new Date();
  await contactRepository.updateFields(ctx.organizationId, input.contactId, set, {
    now,
    assignment: assignmentChanged
      ? {
          organizationId: ctx.organizationId,
          contactId: input.contactId,
          previousUserId: current.assignedUserId,
          assignedUserId: input.assignedUserId ?? null,
          changedBy: ctx.userId,
          reason: current.assignedUserId ? "reassignment" : "assignment",
        }
      : undefined,
    note:
      input.notes !== undefined && input.notes !== current.notes
        ? {
            organizationId: ctx.organizationId,
            contactId: input.contactId,
            body: input.notes ?? "",
            source: "manual",
            createdBy: ctx.userId,
          }
        : undefined,
    priority: input.priority,
    amountCents: input.amountCents,
  });

  if (draftStageId) {
    const lead = await contactEffects.createLead({
      organizationId: ctx.organizationId,
      contactId: input.contactId,
      stageId: draftStageId,
      source: "dueno",
      actorUserId: ctx.userId,
    });
    if (!lead) {
      await contactRepository.setDraft(ctx.organizationId, input.contactId, true);
      return { ok: false, code: "no_stage", message: "No se pudo abrir la oportunidad; el borrador se conservó." };
    }
  }
  const contact = await contactRepository.findById(ctx.organizationId, input.contactId);
  if (!contact) {
    return { ok: false, code: "not_found", message: "Contacto no encontrado" };
  }
  await contactEffects.audit({
    organizationId: ctx.organizationId,
    actorUserId: ctx.userId,
    action: "contact.updated",
    resourceId: input.contactId,
    metadata: {
      changedFields: Object.keys(set).filter((key) => key !== "updatedAt"),
    },
  });
  return { ok: true, contact: serializeContact(contact) };
}

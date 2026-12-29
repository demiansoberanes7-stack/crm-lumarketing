import { planBlock } from "@/server/saas/access";
import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { descNullsLast } from "@/lib/db/order";
import { scoped } from "@/lib/db/tenant";
import { isMediumValue, isSocialNetwork, normalizeMedium } from "@/lib/contact-medium";
import { normalizeContactPhone } from "@/lib/contact-creation-validation";
import { normalizeMx } from "@/lib/meta/client";
import { createLeadForContact } from "@/server/inbox/lead-activity";
import { queueFormLeadEvents } from "@/server/meta-leads/events";
import { recordEvent } from "@/server/notifications/events";
import { publishWebhook } from "@/server/webhooks/dispatcher";
import { upsertFicha } from "@/server/bot/ficha";
import { effectiveSource } from "@/server/contact-source";
import { validateProjectMember } from "@/server/projects/members";
import { ensureReadSchema } from "@/server/read-schema";
import { firstPipelineStage } from "@/server/leads/pipeline";
import type { ContractData } from "@/lib/contract-client-data";
import { CONTACT_TYPE_PIPELINES, toContactType, type ContactType } from "@/lib/contact-type-labels";
import type { FichaDto, PriorityValue } from "@/lib/types";

export function serializeContact(
  c: typeof schema.contact.$inferSelect,
  stageName: string | null = null,
  priority: PriorityValue | null = null,
  amountCents: number | null = null,
  assignedUserName: string | null = null
) {
  return {
    id: c.id,
    assignedUserId: c.assignedUserId,
    assignedUserName,
    name: c.name,
    phone: c.phone,
    notes: c.notes,
    rfc: c.rfc,
    address: c.address,
    birthDate: c.birthDate,
    birthPlace: c.birthPlace,
    occupation: c.occupation,
    maritalStatus: c.maritalStatus,
    contractData: c.contractData ?? {},
    channel: c.channel,
    estado: c.customerSince ? ("cliente" as const) : ("prospecto" as const),
    closedAt: c.closedAt?.toISOString() ?? null,
    tipo: toContactType(c.contactType),
    customerStatus: c.customerStatus as "activo" | "pausado" | "cerrado" | "perdido" | null,
    commissionRateBps: c.commissionRateBps,
    isDraft: c.isDraft,
    stageName,
    amountCents,
    archivedAt: c.archivedAt?.toISOString() ?? null,
    source: effectiveSource(c.source),
    purchaseProduct: c.purchaseProduct,
    purchaseDate: c.purchaseDate?.toISOString() ?? null,
    purchaseAmountCents: c.purchaseAmountCents,
    // Nace NULL como `source`: nadie captura a mano el medio de los cientos de
    // contactos ya existentes, y un valor inventado en el listado sería peor
    // que "sin capturar".
    medium: isMediumValue(c.medium) ? c.medium : null,
    mediumDetail:
      c.medium === "red_social" && isSocialNetwork(c.mediumDetail)
        ? c.mediumDetail
        : null,
    priority,
    // Viaja siempre, aunque esté vacía: la pantalla necesita distinguir "aún
    // no la han llenado" de "este contacto no la trae".
    ficha: (c.ficha as FichaDto | null) ?? {},
    waMarketingOptInAt: c.waMarketingOptInAt?.toISOString() ?? null,
    waMarketingOptInSource: c.waMarketingOptInSource,
  };
}

export async function getContactById(
  organizationId: string,
  contactId: string
) {
  await ensureReadSchema();
  const db = getDb();
  const rows = await db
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
  return rows[0] ?? null;
}

/** Etapa actual del lead del contacto (si existe). */
export async function getContactStage(
  organizationId: string,
  contactId: string
) {
  const db = getDb();
  const rows = await db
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
  return rows[0] ?? null;
}

/* ============================================================
 * Escrituras de contactos — única fuente de verdad, compartida
 * por la API interna del CRM y por el MCP. Toda alta crea lead,
 * publica webhook y normaliza identidad igual que la UI: nada de
 * registros huérfanos cuando se captura desde ChatGPT.
 * ============================================================ */

export type ContactSourceValue =
  | "anuncio"
  | "organico"
  | "referido"
  | "conocido"
  | "compra"
  | "landing"
  | "otro";

export type CreateContactInput = {
  organizationId: string;
  /** null = alta automática (formulario web): no hay un miembro que la firme. */
  actorUserId: string | null;
  name?: string;
  phone?: string;
  notes?: string;
  source?: ContactSourceValue;
  medium?: unknown;
  mediumDetail?: unknown;
  stageId?: string;
  /** Se crea desde la cartera Clientes, no desde una captura de prospecto. */
  isCustomer?: boolean;
  /** Etiqueta de tipo: decide en qué pipeline se abre su oportunidad. */
  contactType?: ContactType;
  /** Ficha incompleta que se completa después; no abre oportunidad todavía. */
  isDraft?: boolean;
  /** No abre oportunidad: quien lo da de alta la creará enseguida con su etapa y monto. */
  skipLead?: boolean;
  assignedUserId?: string | null;
  /** Lo captura el equipo: cuenta para el límite del plan. Un formulario público nunca se frena. */
  countsForPlan?: boolean;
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
       code: "medium" | "duplicate" | "no_stage" | "pipeline" | "member" | "phone" | "name" | "plan";
      message: string;
      contact?: { id: string; name: string } | null;
    };

export async function createContact(
  input: CreateContactInput
): Promise<CreateContactResult> {
  await ensureReadSchema();
  const draft = Boolean(input.isDraft);
  const contactType = input.contactType ?? (input.isCustomer ? "cliente" : "prospecto");
  const name = input.name?.trim() ?? "";
  if (!draft && !name) return { ok: false, code: "name", message: "Captura el nombre del cliente." };
  const medium = normalizeMedium({
    medium: input.medium ?? null,
    mediumDetail: input.mediumDetail ?? null,
  });
  if (!medium.ok && !draft) {
    return { ok: false, code: "medium", message: medium.error };
  }
  try {
    await validateProjectMember(input.organizationId, input.assignedUserId);
  } catch {
    return { ok: false, code: "member", message: "El responsable debe pertenecer a este equipo." };
  }

  if (input.countsForPlan && !draft) {
    const full = await planBlock(input.organizationId, "contactos");
    if (full) return { ok: false, code: "plan", message: full };
  }

  const db = getDb();
  // 003: la identidad WhatsApp se deriva del teléfono normalizado. El formulario
  // permite espacios y signos, pero la identidad siempre viaja en dígitos.
  const phoneDigits = normalizeContactPhone(input.phone ?? "");
  if (!draft && !/^\d{7,15}$/.test(phoneDigits)) {
    return { ok: false, code: "phone", message: "Captura el teléfono en dígitos con código de país." };
  }
  const phone = phoneDigits ? normalizeMx(phoneDigits) : null;
  const contactId = newId("contact");
  const storedName = name || `Borrador ${new Date().toLocaleDateString("es-MX")}`;
  await db
    .insert(schema.contact)
    .values({
      id: contactId,
      organizationId: input.organizationId,
      name: storedName,
      assignedUserId: input.assignedUserId ?? null,
      assignedAt: input.assignedUserId ? new Date() : null,
      createdBy: input.actorUserId,
      phone,
      waIdentity: phone ?? `draft:${contactId}`,
      notes: input.notes ?? null,
      source: input.source ?? null,
      medium: medium.ok ? medium.medium : null,
      mediumDetail: medium.ok ? medium.mediumDetail : null,
      customerSince: input.isCustomer ? new Date() : null,
      customerStatus: input.isCustomer ? "activo" : null,
      contactType,
      isDraft: draft,
    })
    // El canal entra en el target porque entra en el índice único desde 014
    // (`contact_org_channel_identity_uq`). Postgres exige que el ON CONFLICT
    // nombre EXACTAMENTE las columnas de un índice existente: sin `channel`,
    // el alta manual falla con "no unique or exclusion constraint matching".
    .onConflictDoNothing({
      target: [
        schema.contact.organizationId,
        schema.contact.channel,
        schema.contact.waIdentity,
      ],
    });
  const [existingContact] = await db
    .select()
    .from(schema.contact)
    .where(eq(schema.contact.id, contactId))
    .limit(1);
  if (!existingContact) {
    const [previo] = phone ? await db
      .select({ id: schema.contact.id, name: schema.contact.name })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.waIdentity, phone)))
      .limit(1) : [];
    return {
      ok: false,
      code: "duplicate",
      message: "Ya existe un contacto con ese teléfono",
      contact: previo ?? null,
    };
  }

  if (input.assignedUserId) {
    await db.insert(schema.contactAssignmentHistory).values({
      id: newId("contactAssignmentHistory"),
      organizationId: input.organizationId,
      contactId: existingContact.id,
      previousUserId: null,
      assignedUserId: input.assignedUserId,
      changedBy: input.actorUserId,
      reason: "creation",
    });
  }

  if (draft) {
    if (input.notes?.trim()) {
      await db.insert(schema.contactNote).values({
        id: newId("contactNote"),
        organizationId: input.organizationId,
        contactId: existingContact.id,
        body: input.notes,
        source: "manual",
        createdBy: input.actorUserId,
      });
    }
    notifyAssignment({ ...input, contactId: existingContact.id });
    return { ok: true, contact: serializeContact(existingContact), lead: null, draft: true };
  }

  if (input.skipLead) {
    publishWebhook(input.organizationId, "contact.created", {
      contact: { id: existingContact.id, name: existingContact.name, phone: existingContact.phone },
      lead: null,
    });
    notifyAssignment({ ...input, contactId: existingContact.id });
    return { ok: true, contact: serializeContact(existingContact), lead: null };
  }

  // Si el formulario no envió etapa (p. ej. llamada MCP), toma la primera etapa
  // abierta del pipeline correcto para que el contacto no quede huérfano.
  const pipeline = CONTACT_TYPE_PIPELINES[contactType];
  const stage = input.stageId ? null : await firstPipelineStage(input.organizationId, pipeline);
  const stageId = input.stageId ?? stage?.id;
  if (!stageId) {
    await db.delete(schema.contact).where(
      scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, existingContact.id))
    );
    return { ok: false, code: "no_stage", message: "El tablero no tiene etapas abiertas donde colocar al cliente" };
  }

  // Y su lead: un contacto sin lead es invisible en el Pipeline.
  const lead = await createLeadForContact({
    organizationId: input.organizationId,
    contactId: existingContact.id,
    stageId,
    source: input.actorUserId ? "dueno" : "sistema",
    actorUserId: input.actorUserId,
  });
  if (!lead || "blocked" in lead) {
    // Sin etapa abierta no hay oportunidad: dejar el contacto creado sería una
    // ficha huérfana que el usuario no ve y que al reintentar se reporta como
    // duplicado. Se deshace para que el alta pueda repetirse tras crear etapas.
    await db.delete(schema.contact).where(
      scoped(
        schema.contact.organizationId,
        input.organizationId,
        eq(schema.contact.id, existingContact.id)
      )
    );
    return {
      ok: false,
      code: "pipeline",
      message:
        "Este contacto ya está asignado a otro pipeline personalizado.",
    };
  }

  if (input.notes?.trim()) {
    await db.insert(schema.contactNote).values({
      id: newId("contactNote"),
      organizationId: input.organizationId,
      contactId: existingContact.id,
      body: input.notes,
      source: "manual",
      createdBy: input.actorUserId,
    });
  }

  notifyAssignment({ ...input, contactId: existingContact.id });
  publishWebhook(input.organizationId, "contact.created", {
    contact: {
      id: existingContact.id,
      name: existingContact.name,
      phone: existingContact.phone,
    },
    lead: { id: lead.id },
  });

  return {
    ok: true,
    contact: serializeContact(existingContact),
    lead: { id: lead.id },
  };
}

export type UpdateContactInput = {
  /** Marca o quita el cierre. No cambia su módulo ni su etapa. */
  closed?: boolean;
  organizationId: string;
  actorUserId: string;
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
  /** Reemplaza todos los datos de operación y firma del contrato. */
  contractData?: ContractData;
  archived?: boolean;
  ficha?: Record<string, unknown>;
  medium?: unknown;
  mediumDetail?: unknown;
  source?: ContactSourceValue | null;
  purchaseProduct?: string | null;
  purchaseDate?: string | null;
  purchaseAmountCents?: number | null;
  /** Registra o revoca el consentimiento para plantillas de marketing. */
  waMarketingOptIn?: boolean;
  /** Módulo: true = Clientes; false = Prospectos. Ausente = no se toca. */
  isCustomer?: boolean;
  /** Etiqueta de tipo; independiente de que ya sea cliente. */
  contactType?: ContactType;
  /** Permite guardar incompleta o convertir un borrador en ficha operativa. */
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
  input: UpdateContactInput
): Promise<UpdateContactResult> {
  await ensureReadSchema();
  const current = await getContactById(input.organizationId, input.contactId);
  if (!current) {
    return { ok: false, code: "not_found", message: "Contacto no encontrado" };
  }
  if (input.assignedUserId !== undefined) {
    try {
      await validateProjectMember(input.organizationId, input.assignedUserId);
    } catch {
      return { ok: false, code: "member", message: "El responsable debe pertenecer a este equipo." };
    }
  }

  let draftStageId: string | null = null;
  if (current.isDraft && input.isDraft === false) {
    const phoneDigits = normalizeContactPhone(input.phone ?? current.phone ?? "");
    if (!/^\d{7,15}$/.test(phoneDigits)) {
      return { ok: false, code: "phone", message: "Captura un teléfono con código de país para completar el borrador." };
    }
    const pipeline = CONTACT_TYPE_PIPELINES[input.contactType ?? toContactType(current.contactType)];
    const stage = await firstPipelineStage(input.organizationId, pipeline);
    if (!stage) {
      return { ok: false, code: "no_stage", message: "El tablero no tiene una etapa inicial disponible." };
    }
    const phone = normalizeMx(phoneDigits);
    const [duplicate] = await getDb().select({ id: schema.contact.id })
      .from(schema.contact)
      .where(scoped(
        schema.contact.organizationId,
        input.organizationId,
        eq(schema.contact.channel, current.channel),
        eq(schema.contact.waIdentity, phone),
        ne(schema.contact.id, current.id),
      ))
      .limit(1);
    if (duplicate) {
      return { ok: false, code: "duplicate", message: "Ya existe un contacto con ese teléfono." };
    }
    const existingStage = await getContactStage(input.organizationId, input.contactId);
    if (!existingStage) draftStageId = stage.id;
  }

  if (input.ficha !== undefined) {
    const res = await upsertFicha({
      organizationId: input.organizationId,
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
    const medium = normalizeMedium({
      medium: input.medium ?? null,
      mediumDetail: input.mediumDetail ?? null,
    });
    if (!medium.ok && input.isDraft !== true) {
      return { ok: false, code: "medium", message: medium.error };
    }
    set.medium = medium.ok ? medium.medium : null;
    set.mediumDetail = medium.ok ? medium.mediumDetail : null;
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
    const phone = input.phone ? normalizeMx(input.phone.replace(/\D/g, "")) : null;
    set.phone = phone;
    if (phone && current.channel === "whatsapp" && (current.isDraft || !current.waIdentity.includes(":"))) {
      set.waIdentity = phone;
    }
  }
  if (input.notes !== undefined) set.notes = input.notes;
  if (input.rfc !== undefined) set.rfc = input.rfc || null;
  if (input.address !== undefined) set.address = input.address || null;
  if (input.birthDate !== undefined) set.birthDate = input.birthDate || null;
  if (input.birthPlace !== undefined) set.birthPlace = input.birthPlace || null;
  if (input.occupation !== undefined) set.occupation = input.occupation || null;
  if (input.maritalStatus !== undefined) set.maritalStatus = input.maritalStatus || null;
  if (input.contractData !== undefined) set.contractData = input.contractData;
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
  if (input.closed !== undefined && input.closed !== Boolean(current.closedAt)) {
    set.closedAt = input.closed ? new Date() : null;
    set.closedBy = input.closed ? input.actorUserId ?? null : null;
  }
  if (input.contactType !== undefined) set.contactType = input.contactType;
  if (input.customerStatus !== undefined) set.customerStatus = input.customerStatus;
  if (input.commissionRateBps !== undefined) set.commissionRateBps = input.commissionRateBps;
  if (input.isDraft !== undefined) set.isDraft = input.isDraft;

  const db = getDb();
  await db.transaction(async (tx) => {
    await tx
      .update(schema.contact)
      .set(set)
      .where(
        scoped(
          schema.contact.organizationId,
          input.organizationId,
          eq(schema.contact.id, input.contactId)
        )
      );
    if (assignmentChanged) {
      await tx.insert(schema.contactAssignmentHistory).values({
        id: newId("contactAssignmentHistory"),
        organizationId: input.organizationId,
        contactId: input.contactId,
        previousUserId: current.assignedUserId,
        assignedUserId: input.assignedUserId ?? null,
        changedBy: input.actorUserId,
        reason: current.assignedUserId ? "reassignment" : "assignment",
      });
    }
    if (input.notes !== undefined && input.notes !== current.notes) {
      await tx.insert(schema.contactNote).values({
        id: newId("contactNote"),
        organizationId: input.organizationId,
        contactId: input.contactId,
        body: input.notes ?? "",
        source: "manual",
        createdBy: input.actorUserId,
      });
    }
    if (input.priority !== undefined) {
      await tx.update(schema.lead).set({ priority: input.priority, priorityUpdatedAt: new Date(), updatedAt: new Date() })
        .where(scoped(schema.lead.organizationId, input.organizationId, eq(schema.lead.contactId, input.contactId), eq(schema.lead.isPrimary, true)));
    }
    if (input.amountCents !== undefined) {
      await tx.update(schema.lead).set({ amountCents: input.amountCents, updatedAt: new Date() })
        .where(scoped(schema.lead.organizationId, input.organizationId, eq(schema.lead.contactId, input.contactId), eq(schema.lead.isPrimary, true)));
    }
  });
  if (draftStageId) {
    const lead = await createLeadForContact({
      organizationId: input.organizationId,
      contactId: input.contactId,
      stageId: draftStageId,
      source: "dueno",
      actorUserId: input.actorUserId,
    });
    if (!lead) {
      await db.update(schema.contact).set({ isDraft: true, updatedAt: new Date() })
        .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.contactId)));
      return { ok: false, code: "no_stage", message: "No se pudo abrir la oportunidad; el borrador se conservó." };
    }
  }
  if ("closedAt" in set) (await import("@/server/dashboard/query")).forgetDashboard(input.organizationId);
  if (assignmentChanged) notifyAssignment(input);
  if (input.isCustomer && !current.customerSince) {
    await queueFormLeadEvents(input.organizationId, input.contactId, "cliente");
  }
  const contact = await getContactById(input.organizationId, input.contactId);
  if (!contact) {
    return { ok: false, code: "not_found", message: "Contacto no encontrado" };
  }
  return { ok: true, contact: serializeContact(contact) };
}

/** Solo si cambió de persona; a quien se asigna a sí mismo no se le avisa. */
function notifyAssignment(input: { organizationId: string; contactId: string; assignedUserId?: string | null; actorUserId?: string | null }): void {
  if (!input.assignedUserId) return;
  void recordEvent({
    organizationId: input.organizationId,
    type: "contact.assigned",
    subject: { type: "contact", id: input.contactId },
    actorUserId: input.actorUserId ?? null,
  });
}

export type DeleteContactResult =
  | { ok: true; deleted: true }
  | { ok: false; code: "not_found"; message: string };

export async function deleteContact(
  organizationId: string,
  contactId: string
): Promise<DeleteContactResult> {
  const contact = await getContactById(organizationId, contactId);
  if (!contact) {
    return { ok: false, code: "not_found", message: "Contacto no encontrado" };
  }

  const db = getDb();
  await db
    .update(schema.contact)
    .set({ archivedAt: contact.archivedAt ?? new Date(), updatedAt: new Date() })
    .where(
      scoped(
        schema.contact.organizationId,
        organizationId,
        eq(schema.contact.id, contactId)
      )
    );

  // Retirar un cliente del directorio no debe borrar su conversación ni sus
  // mensajes: el hilo conserva el contacto archivado y sigue visible en Inbox.
  return { ok: true, deleted: true };
}

/** Varios a la vez, con la misma regla que `deleteContact`. Devuelve cuántos salieron de la lista. */
export async function removeContacts(organizationId: string, ids: string[]): Promise<number> {
  const C = schema.contact;
  const rows = await getDb().update(C).set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(scoped(C.organizationId, organizationId, and(inArray(C.id, ids), isNull(C.archivedAt)))).returning({ id: C.id });
  return rows.length;
}

export type AddContactNoteInput = {
  organizationId: string;
  actorUserId: string;
  contactId: string;
  body: string;
};

export type AddContactNoteResult =
  | { ok: true; noteId: string }
  | { ok: false; code: "not_found"; message: string };

export async function addContactNote(
  input: AddContactNoteInput
): Promise<AddContactNoteResult> {
  const contact = await getContactById(input.organizationId, input.contactId);
  if (!contact) {
    return { ok: false, code: "not_found", message: "Contacto no encontrado" };
  }

  const noteId = newId("contactNote");
  await getDb()
    .insert(schema.contactNote)
    .values({
      id: noteId,
      organizationId: input.organizationId,
      contactId: input.contactId,
      body: input.body,
      source: "manual",
      createdBy: input.actorUserId,
    });

  return { ok: true, noteId };
}

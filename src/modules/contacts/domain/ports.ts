/**
 * Puertos (contratos) del dominio Contactos. La implementación concreta vive
 * en `infrastructure/` (Drizzle + adaptadores a los servicios legacy de
 * `src/server`). `domain/` y `application/` solo conocen estos tipos.
 */
import type { ContactRecord, ContactStageRow } from "./contact-record";
import type {
  IdentityMatch,
  IdentitySearchFields,
  IdentitySearchOptions,
  IdentitySearchResult,
} from "./identity-resolution";
import type {
  OutboxAggregate,
  BusinessEvent,
} from "@/lib/events/business";

export type ContactOutboxEnqueue = {
  event: BusinessEvent;
  aggregate: OutboxAggregate;
};

export type ContactInsertValues = {
  id: string;
  organizationId: string;
  name: string;
  assignedUserId: string | null;
  assignedAt: Date | null;
  createdBy: string | null;
  phone: string | null;
  waIdentity: string;
  notes: string | null;
  source: string | null;
  email: string | null;
  creditType: string | null;
  budget: string | null;
  zoneOfInterest: string | null;
  referredByContactId?: string | null;
  medium: string | null;
  mediumDetail: string | null;
  customerSince: Date | null;
  customerStatus: string | null;
  isDraft: boolean;
};

export type AssignmentHistoryValues = {
  organizationId: string;
  contactId: string;
  previousUserId: string | null;
  assignedUserId: string | null;
  changedBy: string;
  reason: string;
};

export type NoteValues = {
  organizationId: string;
  contactId: string;
  body: string;
  source: string;
  createdBy: string;
  createdAt?: Date;
};

/** Persistencia de contactos y su historial de asignación. */
export interface ContactRepository {
  findById(organizationId: string, contactId: string): Promise<ContactRecord | null>;
  findStage(organizationId: string, contactId: string): Promise<ContactStageRow | null>;
  insert(
    values: ContactInsertValues,
    outbox?: ContactOutboxEnqueue
  ): Promise<{
    inserted: boolean;
    contact: ContactRecord | null;
    identityWarning?: { ok: boolean; code?: string; message?: string; contact?: ContactRecord };
  }>;
  findByWaIdentity(
    organizationId: string,
    waIdentity: string
  ): Promise<{ id: string; name: string } | null>;
  findDuplicateForCompletion(
    organizationId: string,
    channel: string,
    waIdentity: string,
    excludeId: string
  ): Promise<{ id: string } | null>;
  updateFields(
    organizationId: string,
    contactId: string,
    set: Record<string, unknown>,
    extras: {
      assignment?: AssignmentHistoryValues;
      note?: NoteValues;
      priority?: "alta" | "media" | "baja" | null;
      amountCents?: number | null;
      now: Date;
    }
  ): Promise<void>;
  setDraft(organizationId: string, contactId: string, isDraft: boolean): Promise<void>;
  deleteById(organizationId: string, contactId: string): Promise<void>;

  /** Búsqueda y resolución de identidad */
  searchIdentities(
    organizationId: string,
    fields: IdentitySearchFields,
    options?: IdentitySearchOptions
  ): Promise<IdentitySearchResult>;
  getIdentityMatches(
    result: IdentitySearchResult,
    minScore: number
  ): Promise<Array<IdentityMatch>>;
  shouldSuggestMerge(
    a: ContactRecord,
    b: ContactRecord
  ): Promise<{
    suggest: boolean;
    reason: string;
    minScore: number;
  }>;
}

/** Persistencia de notas y evidencias. */
export interface ContactNoteRepository {
  insert(values: NoteValues): Promise<string>;
  findForContact(
    organizationId: string,
    contactId: string
  ): Promise<{
    id: string;
    notes: string | null;
    createdAt: Date;
    assignedUserId: string | null;
    createdBy: string | null;
  } | null>;
  listForContact(
    organizationId: string,
    contactId: string
  ): Promise<
    {
      id: string;
      body: string;
      source: string | null;
      createdBy: string | null;
      createdAt: Date;
      attachmentId: string | null;
      attachmentMime: string | null;
    }[]
  >;
  insertWithAttachments(input: {
    contactId: string;
    organizationId: string;
    actorUserId: string;
    body: string;
    noteId: string;
    createdAt: Date;
    attachments: { id: string; mime: string; storagePath: string; bytes: number }[];
  }): Promise<void>;
  findAttachment(
    organizationId: string,
    contactId: string,
    noteId: string,
    attachmentId: string
  ): Promise<{ storagePath: string; mimeType: string } | null>;
}

/** Efectos externos inyectados desde `infrastructure/` (servicios legacy). */
export interface ContactEffects {
  createLead(input: {
    organizationId: string;
    contactId: string;
    stageId?: string;
    source: "dueno" | "sistema";
    actorUserId: string | null;
  }): Promise<{ id: string } | { blocked: true } | null>;
  firstStage(organizationId: string, pipeline: "clientes" | "prospectos"): Promise<{ id: string } | null>;
  validateMember(organizationId: string, userId: string | null | undefined): Promise<void>;
  publishContactCreated(
    organizationId: string,
    payload: { contact: { id: string; name: string; phone: string | null }; lead?: { id: string } }
  ): void;
  audit(input: {
    organizationId: string;
    actorUserId: string | null;
    action: "contact.created" | "contact.updated" | "contact.deleted";
    resourceId: string;
    metadata: Record<string, unknown>;
  }): Promise<void>;
  upsertFicha(input: {
    organizationId: string;
    contactId: string;
    ficha: Record<string, unknown>;
  }): Promise<boolean>;
}

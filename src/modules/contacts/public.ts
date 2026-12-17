/**
 * Única frontera pública del módulo Contactos. Solo expone DTOs de dominio y
 * casos de uso; jamás filas de Drizzle, tablas ni repositorios (convención
 * `MODULE_CONVENTIONS.md`, sección 3).
 */

export { contactsModule } from "./manifest";

// Lecturas de compatibilidad (implementadas sobre el repositorio con DTO).
export {
  findContactById as getContactById,
  findContactStage as getContactStage,
} from "./infrastructure/contact-read-repository";
export { getContactForActor } from "./application/contact-read-service";
export { getContactDetail } from "./application/get-contact-detail";
export { getContactAttachment } from "./application/get-contact-attachment";

// Casos de uso de escritura y lectura.
export { createContact } from "./application/create-contact";
export { updateContact } from "./application/update-contact";
export { deleteContact } from "./application/delete-contact";
export { addContactNote } from "./application/add-contact-note";
export { addContactNoteWithAttachments } from "./application/add-contact-note-with-attachments";
export { serializeContact } from "./application/serialize-contact";
export { listContacts } from "./application/list-contacts";
export { getContactNotes } from "./application/get-contact-notes";
export { exportContacts } from "./application/export-contacts";
export { importContacts } from "./application/import-contacts";
export {
  ensureContactInPipeline,
  moveContactToStage,
} from "./application/move-contact-pipeline";

// Reglas puras del dominio.
export {
  normalizeContactMedium,
  normalizeContactPhoneForSave,
  normalizeDraftCompletionPhone,
  pipelineForContact,
  validateContactName,
} from "./domain/contact-rules";
export { normalizeContactPhone, normalizeMx } from "./domain/phone";

// Servicios de resolución de identidad.
export {
  normalizeChannelIdentity,
  isChannelValue,
  CHANNEL_NORMALIZERS,
  type IdentitySearchFields,
  type IdentityMatch,
  type IdentitySearchOptions,
  type IdentitySearchResult,
  searchIdentities,
  calculateMatchScore,
  filterAndSortMatches,
  shouldSuggestMerge,
} from "./domain/identity-resolution";
export {
  isMediumValue,
  isSocialNetwork,
  mediumLabel,
  normalizeMedium,
  MEDIUM_VALUES,
  SOCIAL_NETWORKS,
  MEDIUM_LABELS,
  SOCIAL_LABELS,
  type MediumValue,
  type SocialNetwork,
} from "./domain/medium";

// DTOs de dominio (nunca el tipo crudo de Drizzle).
export type { ContactRecord, ContactStageRow } from "./domain/contact-record";
export type { ContactSourceValue } from "./application/contact-inputs";
export type { CreateContactResult } from "./application/create-contact";
export type { UpdateContactResult } from "./application/update-contact";
export type { DeleteContactResult } from "./application/delete-contact";
export type { AddContactNoteResult } from "./application/add-contact-note";
export type { ContactListFilters, ContactReadScope } from "./application/list-contacts";
export type { ContactExportFilters, ExportedContactRow } from "./application/export-contacts";
export type { ContactNoteDto } from "./application/get-contact-notes";
export type { ImportContactsResult } from "./application/import-contacts";

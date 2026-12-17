import type { BusinessContext } from "@/lib/tenant/context";
import type { PriorityValue } from "@/lib/types";
import type { ContactRecord } from "@/modules/contacts/domain/contact-record";
import {
  createContact as createContactUseCase,
  type CreateContactResult,
} from "@/modules/contacts/application/create-contact";
import {
  updateContact as updateContactUseCase,
  type UpdateContactResult,
} from "@/modules/contacts/application/update-contact";
import {
  deleteContact as deleteContactUseCase,
  type DeleteContactResult,
} from "@/modules/contacts/application/delete-contact";
import {
  addContactNote as addContactNoteUseCase,
  type AddContactNoteResult,
} from "@/modules/contacts/application/add-contact-note";
import { getContactById, getContactStage } from "@/modules/contacts/public";

/**
 * Adaptador temporal de compatibilidad. Las firmas públicas no cambian: los
 * consumidores internos y el MCP siguen pasando `organizationId + actorUserId`,
 * y este módulo construye un contexto de servicio confiable (permisos ya
 * verificados por la capa que los llama) antes de delegar a `application/`.
 *
 * Toda la lógica (validación, lead, webhook, auditoría, ficha, notas) vive en
 * `src/modules/contacts`; aquí solo queda la traducción de firma.
 */
function serviceContext(organizationId: string, userId: string): BusinessContext {
  const role = "internal_service";
  return {
    organizationId,
    userId,
    role,
    membership: { organizationId, role },
    can: () => true,
  };
}

export { getContactById, getContactStage };
export {
  serializeContact,
  type ContactSourceValue,
} from "@/modules/contacts/public";
export type { CreateContactResult, UpdateContactResult, DeleteContactResult, AddContactNoteResult };

export type CreateContactInput = {
  organizationId: string;
  actorUserId: string;
  name?: string;
  phone?: string;
  notes?: string;
  source?: import("@/modules/contacts/public").ContactSourceValue;
  medium?: unknown;
  mediumDetail?: unknown;
  stageId?: string;
  /** Se crea desde la cartera Clientes, no desde una captura de prospecto. */
  isCustomer?: boolean;
  /** Ficha incompleta que se completa después; no abre oportunidad todavía. */
  isDraft?: boolean;
  assignedUserId?: string | null;
};

export async function createContact(
  input: CreateContactInput
): Promise<CreateContactResult> {
  const { organizationId, actorUserId, ...rest } = input;
  return createContactUseCase(serviceContext(organizationId, actorUserId), rest);
}

export type UpdateContactInput = {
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
  archived?: boolean;
  ficha?: Record<string, unknown>;
  medium?: unknown;
  mediumDetail?: unknown;
  source?: import("@/modules/contacts/public").ContactSourceValue | null;
  purchaseProduct?: string | null;
  purchaseDate?: string | null;
  purchaseAmountCents?: number | null;
  /** Registra o revoca el consentimiento para plantillas de marketing. */
  waMarketingOptIn?: boolean;
  /** true = cliente activo; false = prospecto. Ausente = no se toca. */
  isCustomer?: boolean;
  /** Permite guardar incompleta o convertir un borrador en ficha operativa. */
  isDraft?: boolean;
  assignedUserId?: string | null;
  amountCents?: number | null;
  priority?: PriorityValue | null;
  customerStatus?: "activo" | "pausado" | "cerrado" | "perdido" | null;
  commissionRateBps?: number | null;
};

export async function updateContact(
  input: UpdateContactInput
): Promise<UpdateContactResult> {
  const { organizationId, actorUserId, ...rest } = input;
  return updateContactUseCase(serviceContext(organizationId, actorUserId), rest);
}

export async function deleteContact(
  organizationId: string,
  contactId: string,
  actorUserId?: string | null
): Promise<DeleteContactResult> {
  return deleteContactUseCase(serviceContext(organizationId, actorUserId ?? ""), contactId);
}

export type AddContactNoteInput = {
  organizationId: string;
  actorUserId: string;
  contactId: string;
  body: string;
};

export async function addContactNote(
  input: AddContactNoteInput
): Promise<AddContactNoteResult> {
  return addContactNoteUseCase(serviceContext(input.organizationId, input.actorUserId), {
    contactId: input.contactId,
    body: input.body,
  });
}

/** Solo para los adaptadores que reciben filas del ORM de forma transitoria. */
export type { ContactRecord };

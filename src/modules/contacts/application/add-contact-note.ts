import type { BusinessContext } from "@/lib/tenant/context";
import { contactRepository } from "@/modules/contacts/infrastructure/contact-write-repository";
import { insertNote } from "@/modules/contacts/infrastructure/contact-write-repository";

export type AddContactNoteResult =
  | { ok: true; noteId: string }
  | { ok: false; code: "not_found"; message: string };

export async function addContactNote(
  ctx: BusinessContext,
  input: { contactId: string; body: string }
): Promise<AddContactNoteResult> {
  const contact = await contactRepository.findById(ctx.organizationId, input.contactId);
  if (!contact) {
    return { ok: false, code: "not_found", message: "Contacto no encontrado" };
  }

  const noteId = await insertNote({
    organizationId: ctx.organizationId,
    contactId: input.contactId,
    body: input.body,
    source: "manual",
    createdBy: ctx.userId,
  });

  return { ok: true, noteId };
}

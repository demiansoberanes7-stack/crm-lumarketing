import type { BusinessContext } from "@/lib/tenant/context";
import { contactNoteRepository } from "@/modules/contacts/infrastructure/contact-note-repository";

export type NoteAttachmentInput = {
  id: string;
  mime: string;
  storagePath: string;
  bytes: number;
};

/**
 * Persistencia de una nota con sus evidencias: una sola transacción para la
 * nota, los adjuntos y la marca `contact.notes` (contrato histórico del POST).
 */
export async function addContactNoteWithAttachments(
  ctx: BusinessContext,
  input: {
    contactId: string;
    body: string;
    noteId: string;
    createdAt: Date;
    attachments: NoteAttachmentInput[];
  }
): Promise<void> {
  await contactNoteRepository.insertWithAttachments({
    contactId: input.contactId,
    organizationId: ctx.organizationId,
    actorUserId: ctx.userId,
    body: input.body,
    noteId: input.noteId,
    createdAt: input.createdAt,
    attachments: input.attachments,
  });
}

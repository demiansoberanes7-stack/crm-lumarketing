import type { BusinessContext } from "@/lib/tenant/context";
import { getContactForActor } from "./contact-read-service";
import { contactNoteRepository } from "@/modules/contacts/infrastructure/contact-note-repository";

/** Resuelve la evidencia solo si el contacto pertenece al tenant y es visible. */
export async function getContactAttachment(
  ctx: BusinessContext,
  contactId: string,
  noteId: string,
  attachmentId: string
): Promise<{ storagePath: string; mimeType: string } | null> {
  const contact = await getContactForActor(ctx, contactId);
  if (!contact) return null;
  return contactNoteRepository.findAttachment(
    ctx.organizationId,
    contactId,
    noteId,
    attachmentId
  );
}

import { authorizeContact } from "@/lib/auth/resource-access";
import type { BusinessContext } from "@/lib/tenant/context";
import { contactNoteRepository } from "@/modules/contacts/infrastructure/contact-note-repository";

export type ContactNoteDto = {
  id: string;
  body: string;
  source: string;
  createdBy: string | null;
  createdAt: Date;
  attachments: { id: string; url: string; mimeType: string }[];
};

/**
 * Historial de notas de un contacto, en orden cronológico. Incluye la nota
 * legacy del propio contacto cuando no hay filas en `contact_note`. Devuelve
 * `null` si el contacto no existe o el actor no puede verlo (la ruta responde
 * 404 en ambos casos para no filtrar existencia).
 */
export async function getContactNotes(
  ctx: BusinessContext,
  contactId: string
): Promise<ContactNoteDto[] | null> {
  const contact = await contactNoteRepository.findForContact(ctx.organizationId, contactId);
  if (!contact) return null;
  const access = authorizeContact(ctx, "read", {
    organizationId: ctx.organizationId,
    assignedUserId: contact.assignedUserId,
    createdBy: contact.createdBy,
  });
  if (!access.allowed) return null;

  const rows = await contactNoteRepository.listForContact(ctx.organizationId, contactId);
  const grouped = new Map<string, ContactNoteDto>();
  for (const row of rows) {
    const note = grouped.get(row.id) ?? {
      id: row.id,
      body: row.body,
      source: row.source ?? "manual",
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      attachments: [],
    };
    if (row.attachmentId && row.attachmentMime) {
      note.attachments.push({
        id: row.attachmentId,
        url: `/api/contacts/${contactId}/notes/${row.id}/attachments/${row.attachmentId}`,
        mimeType: row.attachmentMime,
      });
    }
    grouped.set(row.id, note);
  }
  const notes = [...grouped.values()];
  const legacyText = contact.notes?.trim();
  if (legacyText && rows.length === 0) {
    notes.unshift({
      id: `legacy-${contact.id}`,
      body: legacyText,
      source: "legacy",
      createdBy: null,
      createdAt: contact.createdAt,
      attachments: [],
    });
  }
  notes.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return notes;
}

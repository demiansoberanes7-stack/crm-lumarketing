import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { ContactNoteRepository, NoteValues } from "@/modules/contacts/domain/ports";

/** Único escritor dentro del módulo de `contact_note` y `contact_note_attachment`. */
export const contactNoteRepository: ContactNoteRepository = {
  async insert(values: NoteValues) {
    const id = newId("contactNote");
    await getDb().insert(schema.contactNote).values({ id, ...values });
    return id;
  },

  async findForContact(organizationId, contactId) {
    const rows = await getDb()
      .select({
        id: schema.contact.id,
        notes: schema.contact.notes,
        createdAt: schema.contact.createdAt,
        assignedUserId: schema.contact.assignedUserId,
        createdBy: schema.contact.createdBy,
      })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
      .limit(1);
    return rows[0] ?? null;
  },

  async listForContact(organizationId, contactId) {
    return getDb()
      .select({
        id: schema.contactNote.id,
        body: schema.contactNote.body,
        source: schema.contactNote.source,
        createdBy: schema.contactNote.createdBy,
        createdAt: schema.contactNote.createdAt,
        attachmentId: schema.contactNoteAttachment.id,
        attachmentMime: schema.contactNoteAttachment.mimeType,
      })
      .from(schema.contactNote)
      .leftJoin(
        schema.contactNoteAttachment,
        and(
          eq(schema.contactNoteAttachment.noteId, schema.contactNote.id),
          eq(schema.contactNoteAttachment.organizationId, organizationId),
          eq(schema.contactNoteAttachment.contactId, contactId)
        )
      )
      .where(
        scoped(
          schema.contactNote.organizationId,
          organizationId,
          eq(schema.contactNote.contactId, contactId)
        )
      )
      .orderBy(asc(schema.contactNote.createdAt), asc(schema.contactNote.id))
      .limit(500);
  },

  async insertWithAttachments(input) {
    const db = getDb();
    await db.transaction(async (tx) => {
      await tx.insert(schema.contactNote).values({
        id: input.noteId,
        organizationId: input.organizationId,
        contactId: input.contactId,
        body: input.body,
        source: "manual",
        createdBy: input.actorUserId,
        createdAt: input.createdAt,
      });
      if (input.attachments.length) {
        await tx.insert(schema.contactNoteAttachment).values(
          input.attachments.map((file) => ({
            id: file.id,
            organizationId: input.organizationId,
            contactId: input.contactId,
            noteId: input.noteId,
            storagePath: file.storagePath,
            mimeType: file.mime,
            bytes: file.bytes,
            uploadedBy: input.actorUserId,
          }))
        );
      }
      await tx
        .update(schema.contact)
        .set({ notes: input.body || null, updatedAt: input.createdAt })
        .where(
          and(
            scoped(schema.contact.organizationId, input.organizationId),
            eq(schema.contact.id, input.contactId)
          )
        );
    });
  },

  async findAttachment(organizationId, contactId, noteId, attachmentId) {
    const rows = await getDb()
      .select({
        storagePath: schema.contactNoteAttachment.storagePath,
        mimeType: schema.contactNoteAttachment.mimeType,
      })
      .from(schema.contactNoteAttachment)
      .where(
        and(
          scoped(schema.contactNoteAttachment.organizationId, organizationId),
          eq(schema.contactNoteAttachment.contactId, contactId),
          eq(schema.contactNoteAttachment.noteId, noteId),
          eq(schema.contactNoteAttachment.id, attachmentId)
        )
      )
      .limit(1);
    return rows[0] ?? null;
  },
};

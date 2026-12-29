import { and, eq } from "drizzle-orm";
import { apiError, withPermission } from "@/lib/api";
import { canAccessAssignedRecord } from "@/lib/auth/team-roles";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getContactById } from "@/server/contacts";
import { contentDisposition } from "@/server/media-path";
import { pickFile, requestedView, streamFile } from "@/server/files/serve";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string; noteId: string; attachmentId: string }> };

export const GET = withPermission("contacts:access", async (session, req: Request, ctx: Params) => {
  const { id, noteId, attachmentId } = await ctx.params;
  const contact = await getContactById(session.organizationId, id);
  if (!contact || !canAccessAssignedRecord(session.role, session.userId, contact.assignedUserId, contact.createdBy)) {
    return apiError(404, "not_found", "Evidencia no encontrada.");
  }
  const [attachment] = await getDb().select({
    storagePath: schema.contactNoteAttachment.storagePath,
    mimeType: schema.contactNoteAttachment.mimeType,
  }).from(schema.contactNoteAttachment).where(and(
    scoped(schema.contactNoteAttachment.organizationId, session.organizationId),
    eq(schema.contactNoteAttachment.contactId, id),
    eq(schema.contactNoteAttachment.noteId, noteId),
    eq(schema.contactNoteAttachment.id, attachmentId)
  )).limit(1);
  if (!attachment) return apiError(404, "not_found", "Evidencia no encontrada.");

  const file = await pickFile(session.organizationId, attachment.storagePath, attachment.mimeType, req);
  const name = `evidencia-${attachmentId}.${attachment.storagePath.split(".").pop()}`;
  const response = file && await streamFile(req, session.organizationId, file, {
    "content-type": file.mime ?? attachment.mimeType,
    "content-disposition": contentDisposition(requestedView(req).download ? "attachment" : "inline", name),
    "cache-control": "private, no-store",
    vary: "Accept",
    "x-content-type-options": "nosniff",
  });
  return response ?? apiError(404, "not_found", "Evidencia no encontrada.");
});

import { and, eq } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { apiError, withPermission } from "@/lib/api";
import { canAccessAssignedRecord } from "@/lib/auth/team-roles";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getContactById } from "@/server/contacts";
import { resolveMediaFile } from "@/server/media-path";
import { acceptsWebp, readOptimizedWebp } from "@/server/media-optimization";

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

  const file = resolveMediaFile(session.organizationId, ...attachment.storagePath.split("/"));
  if (!file) return apiError(404, "not_found", "Evidencia no encontrada.");
  let bytes: Buffer;
  const optimized = attachment.mimeType.startsWith("image/") && acceptsWebp(req.headers.get("accept"))
    ? await readOptimizedWebp(session.organizationId, attachment.storagePath)
    : null;
  try { bytes = optimized ?? await readFile(file); } catch { return apiError(404, "not_found", "Evidencia no encontrada."); }
  return new Response(new Uint8Array(bytes), { headers: {
    "Content-Type": optimized ? "image/webp" : attachment.mimeType,
    "Content-Length": String(bytes.length),
    "Content-Disposition": "inline",
    "Cache-Control": "private, no-store",
    "Vary": "Accept",
    "X-Content-Type-Options": "nosniff",
  } });
});

import { and, asc, eq } from "drizzle-orm";
import { apiError, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { canManageTeam } from "@/lib/auth/team-roles";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { resolveMediaFile } from "@/server/media-path";
import { writeOptimizedWebp } from "@/server/media-optimization";
import { isProductImageMime, sniffProductImage } from "@/lib/product-images";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const GET = withPermission("contacts:access", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const db = getDb();
  const [contact] = await db
    .select({
      id: schema.contact.id,
      notes: schema.contact.notes,
      createdAt: schema.contact.createdAt,
      assignedUserId: schema.contact.assignedUserId,
      createdBy: schema.contact.createdBy,
    })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, session.organizationId, eq(schema.contact.id, id)))
    .limit(1);
  if (!contact) return apiError(404, "not_found", "Contacto no encontrado");
  if (!canManageTeam(session.role) && contact.assignedUserId !== session.userId) return apiError(404, "not_found", "Contacto no encontrado");

  const rows = await db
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
    .leftJoin(schema.contactNoteAttachment, and(
      eq(schema.contactNoteAttachment.noteId, schema.contactNote.id),
      eq(schema.contactNoteAttachment.organizationId, session.organizationId),
      eq(schema.contactNoteAttachment.contactId, id)
    ))
    .where(
      scoped(
        schema.contactNote.organizationId,
        session.organizationId,
        eq(schema.contactNote.contactId, id)
      )
    )
    .orderBy(asc(schema.contactNote.createdAt), asc(schema.contactNote.id))
    .limit(500);
  const grouped = new Map<string, { id: string; body: string; source: string; createdBy: string | null; createdAt: Date; attachments: { id: string; url: string; mimeType: string }[] }>();
  for (const row of rows) {
    const note = grouped.get(row.id) ?? {
      id: row.id, body: row.body, source: row.source ?? "manual", createdBy: row.createdBy,
      createdAt: row.createdAt, attachments: [],
    };
    if (row.attachmentId && row.attachmentMime) {
      note.attachments.push({ id: row.attachmentId, url: `/api/contacts/${id}/notes/${row.id}/attachments/${row.attachmentId}`, mimeType: row.attachmentMime });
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
  return Response.json({ notes });
});

export const POST = withPermission("contacts:access", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const declaredLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > 26 * 1024 * 1024) {
    return apiError(413, "too_large", "Los adjuntos superan el límite permitido.");
  }
  const form = await req.formData().catch(() => null);
  if (!form) return apiError(400, "invalid_body", "Se esperaba multipart/form-data.");
  const text = form.get("body");
  const files = form.getAll("images").filter((entry): entry is File => entry instanceof File && entry.size > 0);
  if (typeof text !== "string" || (!text.trim() && files.length === 0) || text.length > 4000) {
    return apiError(422, "invalid_body", "Escribe una nota o adjunta al menos una imagen (máximo 4,000 caracteres).");
  }
  if (files.length > 5) return apiError(422, "too_many_images", "Adjunta hasta cinco imágenes por nota.");

  const checkedFiles: { bytes: Uint8Array; id: string; mime: string; storagePath: string }[] = [];
  for (const file of files) {
    if (file.size > 5 * 1024 * 1024) return apiError(413, "image_too_large", "Cada imagen debe pesar 5 MB o menos.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const image = sniffProductImage(bytes);
    if (!image || !isProductImageMime(image.mime) || (image.width && image.height && image.width * image.height > 16_000_000)) {
      return apiError(415, "invalid_image", "Usa imágenes JPEG, PNG, WebP o GIF válidas de hasta 16 megapíxeles.");
    }
    const imageId = newId("contactNoteAttachment");
    const extension = image.mime === "image/jpeg" ? "jpg" : image.mime.split("/")[1];
    checkedFiles.push({ bytes, id: imageId, mime: image.mime, storagePath: `contacts/notes/${id}/${imageId}.${extension}` });
  }

  const db = getDb();
  const [contact] = await db
    .select({ id: schema.contact.id, assignedUserId: schema.contact.assignedUserId, createdBy: schema.contact.createdBy })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, session.organizationId, eq(schema.contact.id, id)))
    .limit(1);
  if (!contact) return apiError(404, "not_found", "Contacto no encontrado");
  if (!canManageTeam(session.role) && contact.assignedUserId !== session.userId) return apiError(404, "not_found", "Contacto no encontrado");

  const noteId = newId("contactNote");
  const createdAt = new Date();
  const written: string[] = [];
  try {
    for (const file of checkedFiles) {
      const absolute = resolveMediaFile(session.organizationId, ...file.storagePath.split("/"));
      if (!absolute) return apiError(422, "invalid_image_path", "Ruta de almacenamiento inválida.");
      await mkdir(dirname(absolute), { recursive: true });
      await writeFile(absolute, file.bytes, { flag: "wx", mode: 0o600 });
      await writeOptimizedWebp(session.organizationId, file.storagePath, file.bytes, file.mime);
      written.push(absolute);
    }
    await db.transaction(async (tx) => {
      await tx.insert(schema.contactNote).values({
        id: noteId, organizationId: session.organizationId, contactId: id,
        body: text.trim(), source: "manual", createdBy: session.userId, createdAt,
      });
      if (checkedFiles.length) {
        await tx.insert(schema.contactNoteAttachment).values(checkedFiles.map((file) => ({
          id: file.id, organizationId: session.organizationId, contactId: id,
          noteId, storagePath: file.storagePath, mimeType: file.mime,
          bytes: file.bytes.length, uploadedBy: session.userId,
        })));
      }
      await tx.update(schema.contact).set({ notes: text.trim() || null, updatedAt: createdAt })
        .where(and(scoped(schema.contact.organizationId, session.organizationId), eq(schema.contact.id, id)));
    });
  } catch {
    await Promise.all(written.flatMap((path) => [
      unlink(path).catch(() => undefined),
      unlink(`${path}.optimized.webp`).catch(() => undefined),
    ]));
    return apiError(500, "attachment_save_failed", "No se pudo guardar la nota y sus evidencias.");
  }

  return Response.json({
    note: {
      id: noteId, body: text.trim(), source: "manual", createdBy: session.userId, createdAt,
      attachments: checkedFiles.map((file) => ({ id: file.id, mimeType: file.mime, url: `/api/contacts/${id}/notes/${noteId}/attachments/${file.id}` })),
    },
  }, { status: 201 });
});

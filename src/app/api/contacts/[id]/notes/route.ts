import { apiError } from "@/lib/api";
import { authorizeContact } from "@/lib/auth/resource-access";
import { withBusinessContext } from "@/lib/tenant/request-context";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { resolveMediaFile } from "@/server/media-path";
import { isProductImageMime, sniffProductImage } from "@/lib/product-images";
import { newId } from "@/lib/db/ids";
import {
  addContactNoteWithAttachments,
  getContactById,
  getContactNotes,
} from "@/modules/contacts/public";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const GET = withBusinessContext("contacts:access", async (tenant, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const notes = await getContactNotes(tenant, id);
  if (!notes) return apiError(404, "not_found", "Contacto no encontrado");
  return Response.json({ notes });
});

export const POST = withBusinessContext("contacts:access", async (tenant, req: Request, ctx: Params) => {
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

  const contact = await getContactById(tenant.organizationId, id);
  if (!contact) return apiError(404, "not_found", "Contacto no encontrado");
  const access = authorizeContact(tenant, "read", {
    organizationId: tenant.organizationId,
    assignedUserId: contact.assignedUserId,
    createdBy: contact.createdBy,
  });
  if (!access.allowed) return apiError(404, "not_found", "Contacto no encontrado");

  const noteId = newId("contactNote");
  const createdAt = new Date();
  const written: string[] = [];
  try {
    for (const file of checkedFiles) {
      const absolute = resolveMediaFile(tenant.organizationId, ...file.storagePath.split("/"));
      if (!absolute) return apiError(422, "invalid_image_path", "Ruta de almacenamiento inválida.");
      await mkdir(dirname(absolute), { recursive: true });
      await writeFile(absolute, file.bytes, { flag: "wx", mode: 0o600 });
      written.push(absolute);
    }
    await addContactNoteWithAttachments(tenant, {
      contactId: id,
      body: text.trim(),
      noteId,
      createdAt,
      attachments: checkedFiles.map((file) => ({
        id: file.id,
        mime: file.mime,
        storagePath: file.storagePath,
        bytes: file.bytes.length,
      })),
    });
  } catch {
    await Promise.all(written.map((path) => unlink(path).catch(() => undefined)));
    return apiError(500, "attachment_save_failed", "No se pudo guardar la nota y sus evidencias.");
  }

  return Response.json({
    note: {
      id: noteId, body: text.trim(), source: "manual", createdBy: tenant.userId, createdAt,
      attachments: checkedFiles.map((file) => ({ id: file.id, mimeType: file.mime, url: `/api/contacts/${id}/notes/${noteId}/attachments/${file.id}` })),
    },
  }, { status: 201 });
});

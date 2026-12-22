import { apiError, withPermission } from "@/lib/api";
import { MAX_DOCUMENT_BYTES, isDocumentCategory, validateDocumentSelection, type DocumentCategory } from "@/lib/expedientes-documentos";
import { normalizarRol } from "@/server/permisos/policy";
import {
  uploadExpedienteDocument,
  validateIdempotencyKey,
} from "@/server/expedientes/service";

export const dynamic = "force-dynamic";

export const POST = withPermission("expedientes", "create",async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!normalizarRol(session.role)) return apiError(403, "forbidden", "Sin permiso");
  const { id } = await ctx.params;
  const idempotencyKey = validateIdempotencyKey(req.headers.get("Idempotency-Key"));
  if (!idempotencyKey) return apiError(422, "invalid_idempotency_key", "Falta una clave de idempotencia válida");

  const declaredLength = Number(req.headers.get("Content-Length") ?? "0");
  // El archivo ocupa 15 MiB como máximo; se reserva 1 MiB para el multipart.
  if (Number.isFinite(declaredLength) && declaredLength > MAX_DOCUMENT_BYTES + 1024 * 1024) {
    return apiError(413, "request_too_large", "La petición supera el tamaño permitido");
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return apiError(400, "invalid_form", "Se requiere multipart/form-data");
  }

  const file = formData.get("file");
  if (!(file instanceof File)) return apiError(422, "missing_file", "Falta el archivo");
  const selection = validateDocumentSelection(file);
  if (!selection.ok) return apiError(422, selection.code, selection.message);

  const rawCategory = String(formData.get("category") ?? "adicional");
  if (!isDocumentCategory(rawCategory)) return apiError(422, "invalid_category", "Categoría de documento inválida");
  const category = rawCategory as DocumentCategory;
  const name = String(formData.get("name") ?? file.name).trim().slice(0, 255);
  if (!name) return apiError(422, "invalid_name", "Captura un nombre para el documento");

  let bytes: Buffer;
  try {
    // file.size ya fue validado antes de reservar el Buffer completo.
    bytes = Buffer.from(await file.arrayBuffer());
  } catch {
    return apiError(422, "file_read_error", "No se pudo leer el archivo");
  }
  if (bytes.length !== file.size) return apiError(422, "file_read_error", "El tamaño del archivo cambió durante la carga");

  const result = await uploadExpedienteDocument(session.organizationId, session, {
    expedienteId: id,
    name,
    category,
    bytes,
    idempotencyKey,
  });
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({ ok: true, documentId: result.documentId, replayed: result.replayed }, {
    status: result.replayed ? 200 : 201,
  });
});

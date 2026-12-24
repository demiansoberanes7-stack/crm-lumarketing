import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { eq } from "drizzle-orm";
import { apiError, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { resolveMediaFile } from "@/server/media-path";
import { ensureExpedientesSchema } from "@/server/expedientes/schema";
import { ensureExpedienteFolderPath, validateExpedienteOwner, type ExpedienteScope } from "@/server/expedientes/folders";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

const SCOPES = ["contrato", "cliente", "expediente"] as const;

function esPdf(bytes: Uint8Array): boolean {
  const firma = [0x25, 0x50, 0x44, 0x46, 0x2d];
  return firma.every((byte, index) => bytes[index] === byte);
}

export const GET = withPermission("expedientes:access", async (session, req: Request) => {
  await ensureExpedientesSchema();
  const url = new URL(req.url);
  const all = url.searchParams.get("all") === "true";
  const documentId = url.searchParams.get("id") ?? url.searchParams.get("documentId");
  const scope = url.searchParams.get("scope") ?? "";
  const ownerId = url.searchParams.get("ownerId") ?? "";
  if (all) {
    if (!canManageTeam(session.role)) return apiError(403, "forbidden", "Solo administración puede listar todos los documentos.");
    const documents = await getDb()
      .select({
        id: schema.expedienteDocumento.id,
        organizationId: schema.expedienteDocumento.organizationId,
        scope: schema.expedienteDocumento.scope,
        ownerId: schema.expedienteDocumento.ownerId,
        folder: schema.expedienteDocumento.folder,
        name: schema.expedienteDocumento.name,
        bytes: schema.expedienteDocumento.bytes,
        mimeType: schema.expedienteDocumento.mimeType,
        uploadedBy: schema.expedienteDocumento.uploadedBy,
        createdAt: schema.expedienteDocumento.createdAt,
      })
      .from(schema.expedienteDocumento)
      .where(scoped(
        schema.expedienteDocumento.organizationId,
        session.organizationId,
        documentId ? eq(schema.expedienteDocumento.id, documentId) : undefined
      ));
    return Response.json({ documents });
  }
  if (!(SCOPES as readonly string[]).includes(scope) || !ownerId) {
    return apiError(422, "invalid_scope", "Scope u ownerId inválidos");
  }
  if (!(await validateExpedienteOwner({ organizationId: session.organizationId, scope: scope as ExpedienteScope, ownerId, access: { userId: session.userId, admin: canManageTeam(session.role) } }))) {
    return apiError(404, "owner_not_found", "No se encontró el cliente, contrato o expediente.");
  }
  const docs = await getDb()
    .select()
    .from(schema.expedienteDocumento)
    .where(
      scoped(
        schema.expedienteDocumento.organizationId,
        session.organizationId,
        eq(schema.expedienteDocumento.scope, scope),
        eq(schema.expedienteDocumento.ownerId, ownerId)
      )
    );
  return Response.json({ documents: docs });
});

export const POST = withPermission("expedientes:access", async (session, req: Request) => {
  await ensureExpedientesSchema();
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return apiError(422, "invalid_type", "Se esperaba multipart/form-data");
  }
  const declaredLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > 10 * 1024 * 1024 + 512 * 1024) {
    return apiError(413, "invalid_size", "El PDF supera el límite de 10 MiB");
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return apiError(422, "invalid_body", "No se pudo leer el archivo");
  }
  const file = form.get("file");
  const scope = String(form.get("scope") ?? "");
  const ownerId = String(form.get("ownerId") ?? "");
  const folder = String(form.get("folder") ?? "");
  if (!(file instanceof File)) return apiError(422, "missing_file", "Falta el archivo");
  if (!(SCOPES as readonly string[]).includes(scope) || !ownerId) {
    return apiError(422, "invalid_scope", "Scope u ownerId inválidos");
  }
  if (!(await validateExpedienteOwner({ organizationId: session.organizationId, scope: scope as ExpedienteScope, ownerId, access: { userId: session.userId, admin: canManageTeam(session.role) } }))) {
    return apiError(404, "owner_not_found", "No se encontró el cliente, contrato o expediente.");
  }
  let safeFolder = "";
  if (folder.trim()) {
    const validatedFolder = await ensureExpedienteFolderPath({
      organizationId: session.organizationId,
      scope: scope as ExpedienteScope,
      ownerId,
      path: folder,
      createdBy: session.userId,
    });
    if (!validatedFolder) {
      return apiError(422, "invalid_folder", "La ruta de carpeta no es válida. Usa nombres separados por /.");
    }
    safeFolder = validatedFolder;
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0 || bytes.length > 10 * 1024 * 1024) {
    return apiError(413, "invalid_size", "El PDF debe pesar entre 1 byte y 10 MiB");
  }
  if (!esPdf(bytes)) {
    return apiError(415, "unsupported_file", "Solo se permiten archivos PDF");
  }
  const name = (String(form.get("name") ?? file.name) || "documento.pdf")
    // Mac manda la tilde separada de la letra; NFC las une para no perderla.
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}_.\- ]/gu, "_")
    .slice(0, 255);
  const id = newId("expedienteDocumento");
  const absolute = resolveMediaFile(session.organizationId, "expedientes", `${id}.pdf`);
  if (!absolute) return apiError(422, "invalid_path", "Ruta de almacenamiento inválida");
  try {
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, bytes, { flag: "wx" });
  } catch {
    return apiError(503, "storage_error", "No se pudo guardar el documento en el servidor");
  }
  await getDb().insert(schema.expedienteDocumento).values({
    id,
    organizationId: session.organizationId,
    scope,
    ownerId,
    folder: safeFolder,
    name,
    storagePath: `expedientes/${id}.pdf`,
    bytes: bytes.length,
    mimeType: "application/pdf",
    uploadedBy: session.userId,
  });
  return Response.json({ ok: true, documentId: id }, { status: 201 });
});

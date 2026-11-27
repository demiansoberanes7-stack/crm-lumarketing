import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { resolveMediaFile } from "@/server/media-path";
import { normalizarRol, type SesionAutorizacion } from "@/server/permisos/policy";

export type ExpedienteDocDto = {
  id: string;
  expedienteId: string;
  name: string;
  category: "contrato" | "identificacion" | "comprobante" | "escritura" | "adicional";
  status: "pendiente" | "en_revision" | "aprobado" | "rechazado";
  mimeType: string;
  sizeBytes: number;
  notes: string | null;
  createdAt: string;
};

export type ExpedienteDto = {
  id: string;
  scope: "propiedad" | "cliente" | "contrato";
  title: string;
  propertyId: string | null;
  contractId: string | null;
  contactId: string | null;
  advisorUserId: string | null;
  status: "abierto" | "completo" | "cerrado";
  createdAt: string;
  documents: ExpedienteDocDto[];
};

const ALLOWED_DOC_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);
const MAX_DOC_BYTES = 15 * 1024 * 1024;

export async function listExpedientes(
  organizationId: string,
  session: SesionAutorizacion
): Promise<ExpedienteDto[]> {
  const rol = normalizarRol(session.role);
  if (!rol) return [];
  const db = getDb();

  const whereClause =
    rol === "asesor"
      ? and(
          scoped(schema.expediente.organizationId, organizationId),
          eq(schema.expediente.advisorUserId, session.userId)
        )
      : scoped(schema.expediente.organizationId, organizationId);

  const exps = await db
    .select()
    .from(schema.expediente)
    .where(whereClause)
    .orderBy(desc(schema.expediente.updatedAt));

  if (exps.length === 0) return [];

  const expIds = exps.map((e) => e.id);
  const docs = await db
    .select()
    .from(schema.expedienteDocumento)
    .where(
      and(
        scoped(schema.expedienteDocumento.organizationId, organizationId),
        inArray(schema.expedienteDocumento.expedienteId, expIds)
      )
    )
    .orderBy(desc(schema.expedienteDocumento.createdAt));

  const docsByExp = new Map<string, ExpedienteDocDto[]>();
  for (const d of docs) {
    const list = docsByExp.get(d.expedienteId) ?? [];
    list.push({
      id: d.id,
      expedienteId: d.expedienteId,
      name: d.name,
      category: d.category as ExpedienteDocDto["category"],
      status: d.status as ExpedienteDocDto["status"],
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      notes: d.notes,
      createdAt: d.createdAt.toISOString(),
    });
    docsByExp.set(d.expedienteId, list);
  }

  return exps.map((e) => ({
    id: e.id,
    scope: e.scope as ExpedienteDto["scope"],
    title: e.title,
    propertyId: e.propertyId,
    contractId: e.contractId,
    contactId: e.contactId,
    advisorUserId: e.advisorUserId,
    status: e.status as ExpedienteDto["status"],
    createdAt: e.createdAt.toISOString(),
    documents: docsByExp.get(e.id) ?? [],
  }));
}

export async function createExpediente(
  organizationId: string,
  actorUserId: string,
  input: {
    scope: "propiedad" | "cliente" | "contrato";
    title: string;
    propertyId?: string | null;
    contractId?: string | null;
    contactId?: string | null;
    advisorUserId?: string | null;
  }
): Promise<string> {
  const db = getDb();
  const id = newId("expediente");
  await db.insert(schema.expediente).values({
    id,
    organizationId,
    scope: input.scope,
    title: input.title.trim(),
    propertyId: input.propertyId ?? null,
    contractId: input.contractId ?? null,
    contactId: input.contactId ?? null,
    advisorUserId: input.advisorUserId ?? actorUserId,
    status: "abierto",
    createdBy: actorUserId,
  });
  return id;
}

export async function uploadExpedienteDocument(
  organizationId: string,
  session: SesionAutorizacion,
  expedienteId: string,
  input: {
    name: string;
    category: ExpedienteDocDto["category"];
    mimeType: string;
    bytes: Buffer;
  }
): Promise<{ ok: true; documentId: string } | { ok: false; code: string; message: string }> {
  const rol = normalizarRol(session.role);
  if (!rol) return { ok: false, code: "forbidden", message: "Rol no autorizado" };
  if (!ALLOWED_DOC_MIME.has(input.mimeType)) {
    return { ok: false, code: "unsupported_mime", message: "Solo se admiten archivos PDF, JPG o PNG" };
  }
  if (input.bytes.length === 0 || input.bytes.length > MAX_DOC_BYTES) {
    return { ok: false, code: "invalid_size", message: "El archivo debe pesar entre 1 byte y 15 MiB" };
  }

  const db = getDb();
  const [exp] = await db
    .select()
    .from(schema.expediente)
    .where(
      and(
        scoped(schema.expediente.organizationId, organizationId),
        eq(schema.expediente.id, expedienteId)
      )
    )
    .limit(1);
  if (!exp) return { ok: false, code: "not_found", message: "Expediente no encontrado" };
  if (rol === "asesor" && exp.advisorUserId !== session.userId) {
    return { ok: false, code: "forbidden", message: "No puedes subir documentos a un expediente ajeno" };
  }

  const docId = newId("expedienteDocumento");
  const ext = input.mimeType === "application/pdf" ? "pdf" : input.mimeType === "image/png" ? "png" : "jpg";
  const storageKey = `expedientes/${organizationId}/${expedienteId}/${docId}.${ext}`;
  const absPath = resolveMediaFile(storageKey);
  if (!absPath) {
    return { ok: false, code: "storage_error", message: "Ruta de almacenamiento privada inválida" };
  }

  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  await mkdir(dirname(absPath), { recursive: true });
  await writeFile(absPath, input.bytes);

  await db.insert(schema.expedienteDocumento).values({
    id: docId,
    organizationId,
    expedienteId,
    name: input.name.trim(),
    category: input.category,
    status: "pendiente",
    storageKey,
    mimeType: input.mimeType,
    sizeBytes: input.bytes.length,
    sha256,
    uploadedBy: session.userId,
  });

  return { ok: true, documentId: docId };
}

export async function readExpedienteDocumentWithAudit(
  organizationId: string,
  session: SesionAutorizacion,
  docId: string
): Promise<
  | { ok: true; bytes: Buffer; mimeType: string; name: string }
  | { ok: false; status: number; code: string }
> {
  const rol = normalizarRol(session.role);
  const db = getDb();
  const [row] = await db
    .select({
      doc: schema.expedienteDocumento,
      advisorUserId: schema.expediente.advisorUserId,
    })
    .from(schema.expedienteDocumento)
    .innerJoin(
      schema.expediente,
      and(
        eq(schema.expediente.organizationId, schema.expedienteDocumento.organizationId),
        eq(schema.expediente.id, schema.expedienteDocumento.expedienteId)
      )
    )
    .where(
      and(
        scoped(schema.expedienteDocumento.organizationId, organizationId),
        eq(schema.expedienteDocumento.id, docId)
      )
    )
    .limit(1);

  if (!row) return { ok: false, status: 404, code: "not_found" };

  const allowed =
    rol === "administrador" || (rol === "asesor" && row.advisorUserId === session.userId);

  // Bitácora obligatoria en cada intento de lectura/descarga de documento privado
  await db.insert(schema.accesoBitacora).values({
    id: newId("accesoBitacora"),
    organizationId,
    actorUserId: session.userId,
    resourceType: "expediente_documento",
    resourceId: docId,
    action: "descargar",
    result: allowed ? "permitido" : "denegado",
    reason: allowed ? "Consulta de documento de expediente" : "Asesor sin asignación al expediente",
  });

  if (!allowed) return { ok: false, status: 403, code: "forbidden" };

  const absPath = resolveMediaFile(row.doc.storageKey);
  if (!absPath) return { ok: false, status: 404, code: "not_found" };

  try {
    const bytes = await readFile(absPath);
    return { ok: true, bytes, mimeType: row.doc.mimeType, name: row.doc.name };
  } catch {
    return { ok: false, status: 404, code: "file_missing" };
  }
}

export async function updateExpedienteDocumentStatus(
  organizationId: string,
  reviewerUserId: string,
  docId: string,
  status: ExpedienteDocDto["status"],
  notes?: string | null
): Promise<boolean> {
  const db = getDb();
  const updated = await db
    .update(schema.expedienteDocumento)
    .set({
      status,
      notes: notes ?? null,
      reviewedBy: reviewerUserId,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        scoped(schema.expedienteDocumento.organizationId, organizationId),
        eq(schema.expedienteDocumento.id, docId)
      )
    )
    .returning({ id: schema.expedienteDocumento.id });
  return updated.length > 0;
}

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  isDocumentCategory,
  isDocumentStatus,
  normalizeDocumentName,
  validateDocumentFile,
  type DocumentCategory,
  type DocumentStatus,
} from "@/lib/expedientes-documentos";
import { resolveMediaFile } from "@/server/media-path";
import { normalizarRol, type SesionAutorizacion } from "@/server/permisos/policy";
import { canAccessLead } from "@/server/pipeline-inmobiliario/access";

export type ExpedienteDocEventoDto = {
  id: string;
  eventType: "documento_subido" | "documento_estado_actualizado";
  fromStatus: DocumentStatus | null;
  toStatus: DocumentStatus;
  notes: string | null;
  actorUserId: string | null;
  actorName: string | null;
  createdAt: string;
};

export type ExpedienteDocDto = {
  id: string;
  expedienteId: string;
  name: string;
  category: DocumentCategory;
  status: DocumentStatus;
  mimeType: string;
  sizeBytes: number;
  notes: string | null;
  uploadedBy: string | null;
  uploaderName: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  events: ExpedienteDocEventoDto[];
};

export type ExpedienteDto = {
  id: string;
  scope: "propiedad" | "cliente" | "contrato";
  title: string;
  propertyId: string | null;
  contractId: string | null;
  contactId: string | null;
  relatedName: string;
  advisorUserId: string | null;
  advisorName: string | null;
  status: "abierto" | "completo" | "cerrado";
  createdAt: string;
  updatedAt: string;
  documents: ExpedienteDocDto[];
};

export type CreateExpedienteInput = {
  scope: "propiedad" | "cliente" | "contrato";
  title: string;
  propertyId?: string | null;
  contractId?: string | null;
  contactId?: string | null;
  advisorUserId?: string | null;
  idempotencyKey: string;
};

export type UploadExpedienteDocumentInput = {
  expedienteId: string;
  name: string;
  category: DocumentCategory;
  bytes: Buffer;
  idempotencyKey: string;
};

type Failure = { ok: false; status: number; code: string; message: string };
type Db = ReturnType<typeof getDb>;
type Executor = Pick<Db, "select" | "insert" | "update" | "execute">;

function failure(status: number, code: string, message: string): Failure {
  return { ok: false, status, code, message };
}

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function validateIdempotencyKey(value: string | null): string | null {
  const key = value?.trim() ?? "";
  if (!key || key.length > 200 || /[\u0000-\u001f\u007f]/.test(key)) return null;
  return key;
}

async function lockIdempotency(tx: Executor, organizationId: string, namespace: string, key: string) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${organizationId}:${namespace}:${key}`}, 0))`,
  );
}

/** La ruta guardada es relativa a MEDIA_DIR/{organización}; nunca es una URL pública. */
function resolveDocumentPath(organizationId: string, storageKey: string): string | null {
  const segments = storageKey.split("/");
  if (segments[0] !== "expedientes") return null;
  // Compatibilidad con filas antiguas que incluían organizationId después de expedientes/.
  if (segments[1] === organizationId) segments.splice(1, 1);
  if (segments.length < 3) return null;
  return resolveMediaFile(organizationId, ...segments);
}

function toEventDto(row: {
  event: typeof schema.expedienteDocumentoEvento.$inferSelect;
  actorName: string | null;
}): ExpedienteDocEventoDto {
  return {
    id: row.event.id,
    eventType: row.event.eventType as ExpedienteDocEventoDto["eventType"],
    fromStatus: row.event.fromStatus as DocumentStatus | null,
    toStatus: row.event.toStatus as DocumentStatus,
    notes: row.event.notes,
    actorUserId: row.event.actorUserId,
    actorName: row.actorName,
    createdAt: row.event.createdAt.toISOString(),
  };
}

export async function listExpedientes(
  organizationId: string,
  session: SesionAutorizacion,
): Promise<ExpedienteDto[]> {
  const rol = normalizarRol(session.role);
  if (!rol) return [];
  const db = getDb();
  const whereClause = rol === "asesor"
    ? and(
        scoped(schema.expediente.organizationId, organizationId),
        eq(schema.expediente.advisorUserId, session.userId),
      )
    : scoped(schema.expediente.organizationId, organizationId);

  const exps = await db
    .select({ dossier: schema.expediente, advisorName: schema.user.name })
    .from(schema.expediente)
    .leftJoin(schema.user, eq(schema.user.id, schema.expediente.advisorUserId))
    .where(whereClause)
    .orderBy(desc(schema.expediente.updatedAt));
  if (exps.length === 0) return [];

  const expIds = exps.map((row) => row.dossier.id);
  const docs = await db
    .select({ doc: schema.expedienteDocumento, uploaderName: schema.user.name })
    .from(schema.expedienteDocumento)
    .leftJoin(schema.user, eq(schema.user.id, schema.expedienteDocumento.uploadedBy))
    .where(and(
      scoped(schema.expedienteDocumento.organizationId, organizationId),
      inArray(schema.expedienteDocumento.expedienteId, expIds),
    ))
    .orderBy(desc(schema.expedienteDocumento.createdAt));

  const docIds = docs.map((row) => row.doc.id);
  const eventRows = docIds.length === 0 ? [] : await db
    .select({ event: schema.expedienteDocumentoEvento, actorName: schema.user.name })
    .from(schema.expedienteDocumentoEvento)
    .leftJoin(schema.user, eq(schema.user.id, schema.expedienteDocumentoEvento.actorUserId))
    .where(and(
      scoped(schema.expedienteDocumentoEvento.organizationId, organizationId),
      inArray(schema.expedienteDocumentoEvento.documentoId, docIds),
    ))
    .orderBy(desc(schema.expedienteDocumentoEvento.createdAt));

  const eventsByDoc = new Map<string, ExpedienteDocEventoDto[]>();
  for (const row of eventRows) {
    const list = eventsByDoc.get(row.event.documentoId) ?? [];
    list.push(toEventDto(row));
    eventsByDoc.set(row.event.documentoId, list);
  }

  const docsByExp = new Map<string, ExpedienteDocDto[]>();
  for (const row of docs) {
    const doc = row.doc;
    const list = docsByExp.get(doc.expedienteId) ?? [];
    list.push({
      id: doc.id,
      expedienteId: doc.expedienteId,
      name: doc.name,
      category: doc.category as DocumentCategory,
      status: doc.status as DocumentStatus,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      notes: doc.notes,
      uploadedBy: doc.uploadedBy,
      uploaderName: row.uploaderName,
      reviewedAt: doc.reviewedAt?.toISOString() ?? null,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      events: eventsByDoc.get(doc.id) ?? [],
    });
    docsByExp.set(doc.expedienteId, list);
  }

  const propertyIds = [...new Set(exps.flatMap((row) => row.dossier.propertyId ? [row.dossier.propertyId] : []))];
  const contractIds = [...new Set(exps.flatMap((row) => row.dossier.contractId ? [row.dossier.contractId] : []))];
  const contactIds = [...new Set(exps.flatMap((row) => row.dossier.contactId ? [row.dossier.contactId] : []))];
  const [propertyRows, contractRows, contactRows] = await Promise.all([
    propertyIds.length === 0 ? [] : db.select({ id: schema.property.id, code: schema.property.code, address: schema.property.address })
      .from(schema.property).where(and(scoped(schema.property.organizationId, organizationId), inArray(schema.property.id, propertyIds))),
    contractIds.length === 0 ? [] : db.select({ id: schema.rentalContract.id, tenantName: schema.rentalContract.tenantName })
      .from(schema.rentalContract).where(and(scoped(schema.rentalContract.organizationId, organizationId), inArray(schema.rentalContract.id, contractIds))),
    contactIds.length === 0 ? [] : db.select({ id: schema.contact.id, name: schema.contact.name })
      .from(schema.contact).where(and(scoped(schema.contact.organizationId, organizationId), inArray(schema.contact.id, contactIds))),
  ]);
  const propertyNames = new Map(propertyRows.map((row) => [row.id, `${row.code} · ${row.address}`]));
  const contractNames = new Map(contractRows.map((row) => [row.id, row.tenantName]));
  const contactNames = new Map(contactRows.map((row) => [row.id, row.name]));

  return exps.map(({ dossier: exp, advisorName }) => ({
    id: exp.id,
    scope: exp.scope as ExpedienteDto["scope"],
    title: exp.title,
    propertyId: exp.propertyId,
    contractId: exp.contractId,
    contactId: exp.contactId,
    relatedName: exp.scope === "propiedad"
      ? propertyNames.get(exp.propertyId ?? "") ?? "Propiedad eliminada"
      : exp.scope === "contrato"
        ? contractNames.get(exp.contractId ?? "") ?? "Contrato eliminado"
        : contactNames.get(exp.contactId ?? "") ?? "Cliente eliminado",
    advisorUserId: exp.advisorUserId,
    advisorName,
    status: exp.status as ExpedienteDto["status"],
    createdAt: exp.createdAt.toISOString(),
    updatedAt: exp.updatedAt.toISOString(),
    documents: docsByExp.get(exp.id) ?? [],
  }));
}

async function assertMember(tx: Executor, organizationId: string, userId: string): Promise<boolean> {
  const [member] = await tx.select({ id: schema.member.id }).from(schema.member)
    .where(and(
      scoped(schema.member.organizationId, organizationId),
      eq(schema.member.userId, userId),
      isNull(schema.member.suspendedAt),
    )).limit(1);
  return Boolean(member);
}

async function resolveRelations(
  tx: Executor,
  organizationId: string,
  session: SesionAutorizacion,
  input: CreateExpedienteInput,
): Promise<Failure | { propertyId: string | null; contractId: string | null; contactId: string | null }> {
  const rol = normalizarRol(session.role);
  if (input.scope === "propiedad") {
    if (!input.propertyId || input.contractId || input.contactId) {
      return failure(422, "invalid_relation", "Un expediente de propiedad requiere únicamente su propiedad.");
    }
    const [property] = await tx.select({ id: schema.property.id }).from(schema.property)
      .where(scoped(schema.property.organizationId, organizationId, eq(schema.property.id, input.propertyId))).limit(1);
    if (!property) return failure(404, "not_found", "Propiedad no encontrada.");
    if (rol === "asesor") {
      const [assignment] = await tx.select({ id: schema.propertyAssignment.id }).from(schema.propertyAssignment)
        .where(and(
          scoped(schema.propertyAssignment.organizationId, organizationId),
          eq(schema.propertyAssignment.propertyId, input.propertyId),
          eq(schema.propertyAssignment.assignedUserId, session.userId),
          isNull(schema.propertyAssignment.endedAt),
        )).limit(1);
      if (!assignment) return failure(403, "forbidden", "La propiedad no está asignada a este asesor.");
    }
    return { propertyId: input.propertyId, contractId: null, contactId: null };
  }

  if (input.scope === "contrato") {
    if (!input.contractId) return failure(422, "invalid_relation", "Un expediente contractual requiere un contrato.");
    const [contract] = await tx.select({
      id: schema.rentalContract.id,
      propertyId: schema.rentalContract.propertyId,
      tenantContactId: schema.rentalContract.tenantContactId,
      advisorUserId: schema.rentalContract.advisorUserId,
    }).from(schema.rentalContract)
      .where(scoped(schema.rentalContract.organizationId, organizationId, eq(schema.rentalContract.id, input.contractId))).limit(1);
    if (!contract) return failure(404, "not_found", "Contrato no encontrado.");
    if (rol === "asesor" && contract.advisorUserId !== session.userId) {
      return failure(403, "forbidden", "El contrato no está asignado a este asesor.");
    }
    if (input.propertyId && input.propertyId !== contract.propertyId) {
      return failure(422, "invalid_relation", "La propiedad no corresponde al contrato seleccionado.");
    }
    if (input.contactId && input.contactId !== contract.tenantContactId) {
      return failure(422, "invalid_relation", "El cliente no corresponde al contrato seleccionado.");
    }
    return { propertyId: contract.propertyId, contractId: contract.id, contactId: contract.tenantContactId };
  }

  if (!input.contactId || input.propertyId || input.contractId) {
    return failure(422, "invalid_relation", "Un expediente de cliente requiere únicamente su cliente.");
  }
  const [contact] = await tx.select({ id: schema.contact.id }).from(schema.contact)
    .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, input.contactId))).limit(1);
  if (!contact) return failure(404, "not_found", "Cliente no encontrado.");
  if (rol === "asesor") {
    const leads = await tx.select({ id: schema.lead.id }).from(schema.lead)
      .where(and(scoped(schema.lead.organizationId, organizationId), eq(schema.lead.contactId, input.contactId)));
    let accessible = false;
    for (const lead of leads) {
      if (await canAccessLead({ ...session, organizationId }, lead.id, tx)) { accessible = true; break; }
    }
    if (!accessible) return failure(403, "forbidden", "El cliente no tiene oportunidades asignadas a este asesor.");
  }
  return { propertyId: null, contractId: null, contactId: input.contactId };
}

export async function createExpediente(
  organizationId: string,
  session: SesionAutorizacion,
  input: CreateExpedienteInput,
): Promise<{ ok: true; id: string; replayed: boolean } | Failure> {
  const rol = normalizarRol(session.role);
  if (!rol) return failure(403, "forbidden", "Rol no autorizado.");
  const title = normalizeDocumentName(input.title);
  if (!title) return failure(422, "invalid_title", "Captura un título para el expediente.");
  const normalized: CreateExpedienteInput = {
    ...input,
    title,
    propertyId: input.propertyId ?? null,
    contractId: input.contractId ?? null,
    contactId: input.contactId ?? null,
    advisorUserId: rol === "asesor" ? session.userId : input.advisorUserId ?? session.userId,
  };
  const requestHash = hash({ organizationId, userId: session.userId, input: normalized });
  const db = getDb();
  return db.transaction(async (tx) => {
    await lockIdempotency(tx, organizationId, "expediente", input.idempotencyKey);
    const [existing] = await tx.select().from(schema.expediente)
      .where(scoped(schema.expediente.organizationId, organizationId, eq(schema.expediente.idempotencyKey, input.idempotencyKey))).limit(1);
    if (existing) {
      if (existing.requestHash !== requestHash) return failure(409, "idempotency_conflict", "La clave ya se usó con otros datos.");
      return { ok: true, id: existing.id, replayed: true };
    }
    const relations = await resolveRelations(tx, organizationId, session, normalized);
    if ("ok" in relations) return relations;
    if (!await assertMember(tx, organizationId, normalized.advisorUserId ?? session.userId)) {
      return failure(422, "member_not_found", "El asesor debe pertenecer a esta organización.");
    }
    const id = newId("expediente");
    await tx.insert(schema.expediente).values({
      id,
      organizationId,
      scope: normalized.scope,
      title,
      ...relations,
      advisorUserId: normalized.advisorUserId,
      status: "abierto",
      createdBy: session.userId,
      idempotencyKey: input.idempotencyKey,
      requestHash,
    });
    return { ok: true, id, replayed: false };
  });
}

export async function uploadExpedienteDocument(
  organizationId: string,
  session: SesionAutorizacion,
  input: UploadExpedienteDocumentInput,
): Promise<{ ok: true; documentId: string; replayed: boolean } | Failure> {
  const rol = normalizarRol(session.role);
  if (!rol) return failure(403, "forbidden", "Rol no autorizado.");
  if (!isDocumentCategory(input.category)) return failure(422, "invalid_category", "Categoría de documento inválida.");
  const name = normalizeDocumentName(input.name);
  if (!name) return failure(422, "invalid_name", "Captura un nombre para el documento.");
  const checked = validateDocumentFile(input.bytes, name);
  if (!checked.ok) return failure(422, checked.code, checked.message);
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const requestHash = hash({
    organizationId,
    userId: session.userId,
    expedienteId: input.expedienteId,
    name,
    category: input.category,
    mimeType: checked.mimeType,
    sizeBytes: input.bytes.length,
    sha256,
  });
  const db = getDb();
  let finalPath: string | null = null;
  let tempPath: string | null = null;
  try {
    return await db.transaction(async (tx) => {
      await lockIdempotency(tx, organizationId, "documento_upload", input.idempotencyKey);
      const [exp] = await tx.select().from(schema.expediente).where(and(
        scoped(schema.expediente.organizationId, organizationId),
        eq(schema.expediente.id, input.expedienteId),
      )).limit(1);
      if (!exp) return failure(404, "not_found", "Expediente no encontrado.");
      if (rol === "asesor" && exp.advisorUserId !== session.userId) {
        return failure(403, "forbidden", "No puedes subir documentos a un expediente ajeno.");
      }
      const [existing] = await tx.select().from(schema.expedienteDocumento).where(and(
        scoped(schema.expedienteDocumento.organizationId, organizationId),
        eq(schema.expedienteDocumento.idempotencyKey, input.idempotencyKey),
      )).limit(1);
      if (existing) {
        if (existing.requestHash !== requestHash || existing.uploadedBy !== session.userId) {
          return failure(409, "idempotency_conflict", "La clave ya se usó con otros datos.");
        }
        return { ok: true, documentId: existing.id, replayed: true };
      }

      const docId = newId("expedienteDocumento");
      const storageKey = `expedientes/${input.expedienteId}/${docId}.${checked.extension}`;
      finalPath = resolveDocumentPath(organizationId, storageKey);
      tempPath = resolveDocumentPath(organizationId, `expedientes/${input.expedienteId}/${docId}.upload.tmp`);
      if (!finalPath || !tempPath) return failure(422, "storage_error", "Ruta de almacenamiento privada inválida.");
      try {
        await mkdir(dirname(finalPath), { recursive: true, mode: 0o700 });
        await writeFile(tempPath, input.bytes, { flag: "wx", mode: 0o600 });
        await rename(tempPath, finalPath);
      } catch {
        return failure(503, "storage_error", "No se pudo guardar el archivo. Revisa el volumen privado de documentos.");
      }

      try {
        await tx.insert(schema.expedienteDocumento).values({
          id: docId,
          organizationId,
          expedienteId: input.expedienteId,
          name,
          category: input.category,
          status: "pendiente",
          storageKey,
          mimeType: checked.mimeType,
          sizeBytes: input.bytes.length,
          sha256,
          uploadedBy: session.userId,
          idempotencyKey: input.idempotencyKey,
          requestHash,
        });
        await tx.insert(schema.expedienteDocumentoEvento).values({
          id: newId("expedienteDocumentoEvento"),
          organizationId,
          documentoId: docId,
          eventType: "documento_subido",
          fromStatus: null,
          toStatus: "pendiente",
          idempotencyKey: `documento_subido:${input.idempotencyKey}`,
          requestHash,
          actorUserId: session.userId,
        });
        await tx.update(schema.expediente).set({ updatedAt: new Date() })
          .where(scoped(schema.expediente.organizationId, organizationId, eq(schema.expediente.id, input.expedienteId)));
      } catch (error) {
        await unlink(finalPath).catch(() => undefined);
        throw error;
      }
      return { ok: true, documentId: docId, replayed: false };
    });
  } catch (error) {
    if (tempPath) await unlink(tempPath).catch(() => undefined);
    if (finalPath) await unlink(finalPath).catch(() => undefined);
    throw error;
  }
}

async function auditDocumentAccess(
  organizationId: string,
  session: SesionAutorizacion,
  docId: string,
  allowed: boolean,
  reason: string,
) {
  await getDb().insert(schema.accesoBitacora).values({
    id: newId("accesoBitacora"),
    organizationId,
    actorUserId: session.userId,
    resourceType: "expediente_documento",
    resourceId: docId,
    action: "descargar",
    result: allowed ? "permitido" : "denegado",
    reason,
  });
}

export async function readExpedienteDocumentWithAudit(
  organizationId: string,
  session: SesionAutorizacion,
  docId: string,
): Promise<
  | { ok: true; bytes: Buffer; mimeType: string; name: string; sizeBytes: number }
  | { ok: false; status: number; code: string }
> {
  const rol = normalizarRol(session.role);
  const db = getDb();
  if (!rol) {
    await auditDocumentAccess(organizationId, session, docId, false, "Rol sin permiso para documentos privados");
    return { ok: false, status: 403, code: "forbidden" };
  }
  const [row] = await db.select({
    doc: schema.expedienteDocumento,
    advisorUserId: schema.expediente.advisorUserId,
  }).from(schema.expedienteDocumento)
    .innerJoin(schema.expediente, and(
      eq(schema.expediente.organizationId, schema.expedienteDocumento.organizationId),
      eq(schema.expediente.id, schema.expedienteDocumento.expedienteId),
    ))
    .where(and(
      scoped(schema.expedienteDocumento.organizationId, organizationId),
      eq(schema.expedienteDocumento.id, docId),
    )).limit(1);
  if (!row) {
    await auditDocumentAccess(organizationId, session, docId, false, "Documento no encontrado en la organización");
    return { ok: false, status: 404, code: "not_found" };
  }
  const allowed = rol === "administrador" || (rol === "asesor" && row.advisorUserId === session.userId);
  await auditDocumentAccess(
    organizationId,
    session,
    docId,
    allowed,
    allowed ? "Consulta autorizada de documento privado" : "Asesor sin asignación al expediente",
  );
  if (!allowed) return { ok: false, status: 403, code: "forbidden" };

  const absPath = resolveDocumentPath(organizationId, row.doc.storageKey);
  if (!absPath) return { ok: false, status: 404, code: "not_found" };
  try {
    const fileStat = await stat(absPath);
    if (!fileStat.isFile() || fileStat.size === 0 || fileStat.size > 15 * 1024 * 1024) {
      return { ok: false, status: 409, code: "file_invalid" };
    }
    const bytes = await readFile(absPath);
    if (bytes.length !== row.doc.sizeBytes || createHash("sha256").update(bytes).digest("hex") !== row.doc.sha256) {
      return { ok: false, status: 409, code: "file_integrity" };
    }
    return { ok: true, bytes, mimeType: row.doc.mimeType, name: row.doc.name, sizeBytes: bytes.length };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { ok: false, status: code === "ENOENT" ? 404 : 409, code: code === "ENOENT" ? "file_missing" : "file_invalid" };
  }
}

export async function updateExpedienteDocumentStatus(
  organizationId: string,
  session: SesionAutorizacion,
  docId: string,
  status: DocumentStatus,
  notes: string | null | undefined,
  idempotencyKey: string,
): Promise<{ ok: true; replayed: boolean } | Failure> {
  if (normalizarRol(session.role) !== "administrador") {
    return failure(403, "forbidden", "Solo un administrador puede revisar documentos.");
  }
  if (!isDocumentStatus(status)) return failure(422, "invalid_status", "Estado de revisión inválido.");
  const normalizedNotes = notes === undefined ? undefined : normalizeDocumentName(notes ?? "") || null;
  if (status === "rechazado" && !normalizedNotes) {
    return failure(422, "notes_required", "Explica el motivo del rechazo.");
  }
  const requestHash = hash({ organizationId, userId: session.userId, docId, status, notes: normalizedNotes ?? null });
  const db = getDb();
  return db.transaction(async (tx) => {
    await lockIdempotency(tx, organizationId, "documento_estado", idempotencyKey);
    const [existingEvent] = await tx.select().from(schema.expedienteDocumentoEvento)
      .where(and(
        scoped(schema.expedienteDocumentoEvento.organizationId, organizationId),
        eq(schema.expedienteDocumentoEvento.idempotencyKey, `documento_estado_actualizado:${idempotencyKey}`),
      )).limit(1);
    if (existingEvent) {
      if (existingEvent.documentoId !== docId || existingEvent.requestHash !== requestHash) {
        return failure(409, "idempotency_conflict", "La clave ya se usó con otros datos.");
      }
      return { ok: true, replayed: true };
    }
    const [doc] = await tx.select().from(schema.expedienteDocumento)
      .where(scoped(schema.expedienteDocumento.organizationId, organizationId, eq(schema.expedienteDocumento.id, docId)))
      .limit(1).for("update");
    if (!doc) return failure(404, "not_found", "Documento no encontrado.");
    const nextNotes = normalizedNotes === undefined ? doc.notes : normalizedNotes;
    await tx.update(schema.expedienteDocumento).set({
      status,
      notes: nextNotes,
      reviewedBy: session.userId,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    }).where(scoped(schema.expedienteDocumento.organizationId, organizationId, eq(schema.expedienteDocumento.id, docId)));
    await tx.insert(schema.expedienteDocumentoEvento).values({
      id: newId("expedienteDocumentoEvento"),
      organizationId,
      documentoId: docId,
      eventType: "documento_estado_actualizado",
      fromStatus: doc.status as DocumentStatus,
      toStatus: status,
      notes: nextNotes,
      idempotencyKey: `documento_estado_actualizado:${idempotencyKey}`,
      requestHash,
      actorUserId: session.userId,
    });
    await tx.update(schema.expediente).set({ updatedAt: new Date() })
      .where(scoped(schema.expediente.organizationId, organizationId, eq(schema.expediente.id, doc.expedienteId)));
    return { ok: true, replayed: false };
  });
}

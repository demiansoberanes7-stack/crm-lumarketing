/** Regresión de expedientes privados contra HTTP real, disco y PostgreSQL aislada. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import postgres from "postgres";

const base = process.env.APP_BASE_URL ?? "http://localhost:3100";
const host = new URL(base).hostname;
assert(["localhost", "127.0.0.1", "::1"].includes(host), "La prueba sólo corre contra local");
assert(process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === "/zorro_test", "Esta prueba requiere DATABASE_URL apuntando a /zorro_test");

const sql = postgres(process.env.DATABASE_URL, { max: 3 });
const mediaDir = resolve(process.env.MEDIA_DIR ?? "./.dev-media");
const suffix = `${Date.now().toString(36)}${randomUUID().slice(0, 4)}`;
const password = "password-e2e-123";
const passwordHash = await hashPassword(password);
const ownerEmail = `owner-exp-${suffix}@zorro.test`;
const advisorEmail = `advisor-exp-${suffix}@zorro.test`;
const otherAdvisorEmail = `advisor2-exp-${suffix}@zorro.test`;
const foreignEmail = `foreign-exp-${suffix}@zorro.test`;
const cookies = { owner: "", advisor: "", other: "", foreign: "" };
let checks = 0;
let ownerId;
let advisorId;
let otherAdvisorId;
let organizationId;
let propertyId;
let foreignPropertyId;
let contactId;
let contractId;
let propertyDossierId;
let contractDossierId;
let clientDossierId;
let documentId;
let storageKey;

function check(name, condition, detail = "") {
  assert.ok(condition, `${name}${detail ? ` — ${JSON.stringify(detail)}` : ""}`);
  checks++;
  console.log(`OK ${name}`);
}

async function request(path, { method = "GET", body, cookie = cookies.owner, jar = "owner", headers = {}, form } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      origin: base,
      ...(cookie ? { cookie } : {}),
      ...(headers),
      ...(form ? {} : body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const setCookies = response.headers.getSetCookie();
  if (setCookies.length) cookies[jar] = setCookies.map((item) => item.split(";")[0]).join("; ");
  return { status: response.status, headers: response.headers, data: await response.json().catch(() => null) };
}

function mutate(path, body, idempotencyKey, options = {}) {
  return request(path, { ...options, method: "POST", body, headers: { "Idempotency-Key": idempotencyKey } });
}

function patch(path, body, idempotencyKey, options = {}) {
  return request(path, { ...options, method: "PATCH", body, headers: { "Idempotency-Key": idempotencyKey } });
}

async function signIn(email, jar) {
  const result = await request("/api/auth/sign-in/email", { method: "POST", cookie: "", jar, body: { email, password } });
  check(`login ${jar}`, result.status === 200);
  return result.data.user.id;
}

async function createOwner(email, name, organizationName) {
  const userId = randomUUID();
  const orgId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${userId}, ${name}, ${email}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO organization (id, name, slug, created_at)
      VALUES (${orgId}, ${organizationName}, ${`e2e-exp-${suffix}-${userId.slice(0, 8)}`}, now())`;
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${orgId}, ${userId}, 'owner', now())`;
  });
  return { userId, organizationId: orgId };
}

async function createAdvisor(email, name, orgId) {
  const userId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${userId}, ${name}, ${email}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${orgId}, ${userId}, 'member', now())`;
  });
  return userId;
}

function tinyPng() {
  return Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7p8AAAAASUVORK5CYII=", "base64");
}

function multipart(fileName, bytes, category = "adicional") {
  const form = new FormData();
  form.append("file", new File([bytes], fileName, { type: "text/plain" }));
  form.append("name", fileName);
  form.append("category", category);
  return form;
}

async function upload(dossierId, fileName, bytes, key, options = {}) {
  return request(`/api/expedientes/${dossierId}/documentos`, {
    method: "POST",
    form: multipart(fileName, bytes, options.category),
    headers: { "Idempotency-Key": key },
    ...options,
  });
}

async function content(docId, cookie = cookies.owner) {
  const response = await fetch(`${base}/api/expedientes/documentos/${docId}/contenido`, {
    headers: { origin: base, ...(cookie ? { cookie } : {}) },
  });
  return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) };
}

async function waitForServer() {
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch { /* el servidor todavía levanta */ }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("El servidor aislado no estuvo disponible");
}

try {
  await waitForServer();
  await sql`DELETE FROM rate_limit_bucket WHERE key LIKE '/sign-in/email:%' OR key LIKE '/sign-up/email:%'`;
  check("expedientes requiere sesión", (await fetch(`${base}/api/expedientes`)).status === 401);

  const owner = await createOwner(ownerEmail, "Owner expedientes E2E", `Expedientes ${suffix}`);
  ownerId = owner.userId;
  organizationId = owner.organizationId;
  advisorId = await createAdvisor(advisorEmail, "Asesor expedientes E2E", organizationId);
  otherAdvisorId = await createAdvisor(otherAdvisorEmail, "Asesor no asignado E2E", organizationId);
  const foreign = await createOwner(foreignEmail, "Owner ajeno expedientes", `Ajeno expedientes ${suffix}`);
  await signIn(ownerEmail, "owner");
  await signIn(advisorEmail, "advisor");
  await signIn(otherAdvisorEmail, "other");
  await signIn(foreignEmail, "foreign");

  const property = await request("/api/propiedades", { method: "POST", body: {
    property: { code: `EXP-${suffix}`, type: "casa", address: `Calle expedientes ${suffix}`, city: "Tijuana", neighborhood: "Centro E2E" },
    listing: { operation: "venta", priceCents: 100_000_000, currency: "MXN" },
  } });
  check("crea propiedad real para expediente", property.status === 201);
  propertyId = property.data.id;
  const foreignProperty = await request("/api/propiedades", { cookie: cookies.foreign, jar: "foreign", method: "POST", body: {
    property: { code: `FEXP-${suffix}`, type: "casa", address: "Propiedad de otro tenant", city: "Tijuana", neighborhood: "Ajeno" },
    listing: { operation: "venta", priceCents: 1, currency: "MXN" },
  } });
  check("crea propiedad en tenant ajeno", foreignProperty.status === 201);
  foreignPropertyId = foreignProperty.data.id;

  const assigned = await request(`/api/propiedades/${propertyId}/asignaciones`, { method: "POST", body: { userId: advisorId } });
  check("asigna propiedad al asesor", assigned.status === 201 || assigned.status === 200);
  const board = await request("/api/pipeline/board");
  const nuevo = board.data.stages.find((stage) => stage.stageKey === "nuevo");
  const contact = await request("/api/contacts", { method: "POST", body: {
    name: `Cliente expedientes ${suffix}`,
    phone: `521664${(Date.now() % 10000000).toString().padStart(7, "0")}`,
    email: `cliente-exp-${suffix}@example.test`,
    propertyId,
    advisorUserId: advisorId,
    stageId: nuevo.id,
    pipelineKey: "inmobiliario",
    amountCents: 100_000_000,
    currency: "MXN",
    source: "referido",
    medium: "otro",
  } });
  check("crea cliente y oportunidad asignada", contact.status === 201 && Boolean(contact.data.lead?.id));
  contactId = contact.data.contact.id;

  const listing = await request(`/api/propiedades/${propertyId}/publicaciones`, { method: "POST", body: {
    operation: "renta", priceCents: 250_000, currency: "MXN",
  } });
  await request(`/api/publicaciones/${listing.data.listingId}/estado`, { method: "PATCH", body: {
    expectedStatus: "borrador", status: "activa", reason: null,
  } });
  const contract = await mutate("/api/rentas/contratos", {
    propertyId,
    listingId: listing.data.listingId,
    tenantContactId: contactId,
    tenantName: `Inquilino expedientes ${suffix}`,
    advisorUserId: advisorId,
    monthlyRentCents: 250_000,
    depositCents: 250_000,
    currency: "MXN",
    paymentDay: 1,
    startDate: "2026-11-01",
    endDate: "2027-11-01",
  }, `contrato-exp-${suffix}`);
  check("crea contrato real con cliente y asesor", contract.status === 201);
  contractId = contract.data.contractId;

  const propertyPayload = { scope: "propiedad", title: `Expediente propiedad ${suffix}`, propertyId, advisorUserId: advisorId };
  const propertyCreate = await mutate("/api/expedientes", propertyPayload, `exp-prop-${suffix}`);
  check("crea expediente de propiedad", propertyCreate.status === 201);
  propertyDossierId = propertyCreate.data.id;
  const propertyReplay = await mutate("/api/expedientes", propertyPayload, `exp-prop-${suffix}`);
  check("alta de expediente es idempotente", propertyReplay.status === 200 && propertyReplay.data.id === propertyDossierId && propertyReplay.data.replayed);
  const propertyConflict = await mutate("/api/expedientes", { ...propertyPayload, title: "Otro título" }, `exp-prop-${suffix}`);
  check("conflicto de idempotencia en expediente", propertyConflict.status === 409 && propertyConflict.data.error.code === "idempotency_conflict");
  const missingKey = await request("/api/expedientes", { method: "POST", body: propertyPayload });
  check("alta de expediente exige idempotencia", missingKey.status === 422 && missingKey.data.error.code === "invalid_idempotency_key");

  const contractCreate = await mutate("/api/expedientes", { scope: "contrato", title: `Expediente contrato ${suffix}`, contractId, advisorUserId: advisorId }, `exp-contract-${suffix}`);
  check("crea expediente contractual separado", contractCreate.status === 201);
  contractDossierId = contractCreate.data.id;
  const clientCreate = await mutate("/api/expedientes", { scope: "cliente", title: `Expediente cliente ${suffix}`, contactId, advisorUserId: advisorId }, `exp-client-${suffix}`);
  check("crea expediente de cliente separado", clientCreate.status === 201);
  clientDossierId = clientCreate.data.id;

  const invalidRelation = await mutate("/api/expedientes", { scope: "propiedad", title: "Relación inválida", propertyId, contactId, advisorUserId: advisorId }, `exp-invalid-${suffix}`);
  check("rechaza relaciones incompatibles", invalidRelation.status === 422 && invalidRelation.data.error.code === "invalid_relation");
  const crossTenant = await mutate("/api/expedientes", { scope: "propiedad", title: "Tenant ajeno", propertyId: foreignPropertyId, advisorUserId: advisorId }, `exp-foreign-${suffix}`);
  check("impide relacionar propiedad de otra organización", crossTenant.status === 404 && crossTenant.data.error.code === "not_found");
  const foreignAdvisor = await mutate("/api/expedientes", { scope: "propiedad", title: "Asesor ajeno", propertyId, advisorUserId: foreign.userId }, `exp-foreign-advisor-${suffix}`);
  check("impide asignar asesor de otra organización", foreignAdvisor.status === 422 && foreignAdvisor.data.error.code === "member_not_found");
  const unassignedCreate = await mutate("/api/expedientes", { scope: "propiedad", title: "Sin asignación", propertyId, advisorUserId: otherAdvisorId }, `exp-unassigned-${suffix}`, { cookie: cookies.other, jar: "other" });
  check("asesor no crea expediente de propiedad ajena", unassignedCreate.status === 403);
  const forcedSelf = await mutate("/api/expedientes", { scope: "cliente", title: "Autoadignación asesor", contactId, advisorUserId: otherAdvisorId }, `exp-self-${suffix}`, { cookie: cookies.advisor, jar: "advisor" });
  check("asesor se asigna a sí mismo aunque mande otro id", forcedSelf.status === 201);

  const adminList = await request("/api/expedientes");
  const adminProperty = adminList.data.expedientes.find((item) => item.id === propertyDossierId);
  const adminContract = adminList.data.expedientes.find((item) => item.id === contractDossierId);
  check("listado incluye nombres reales de propiedad y contrato", adminProperty?.relatedName.includes(`Calle expedientes ${suffix}`) && adminContract?.relatedName.includes(`Inquilino expedientes ${suffix}`));
  check("expediente contractual conserva propiedad y cliente", adminContract?.propertyId === propertyId && adminContract?.contactId === contactId && adminContract?.scope === "contrato");
  const advisorList = await request("/api/expedientes", { cookie: cookies.advisor, jar: "advisor" });
  check("asesor sólo lista expedientes asignados", advisorList.status === 200 && advisorList.data.expedientes.some((item) => item.id === propertyDossierId) && advisorList.data.expedientes.every((item) => item.advisorUserId === advisorId));
  const otherList = await request("/api/expedientes", { cookie: cookies.other, jar: "other" });
  check("asesor no asignado no lista expedientes ajenos", otherList.data.expedientes.length === 0);
  const foreignList = await request("/api/expedientes", { cookie: cookies.foreign, jar: "foreign" });
  check("tenant ajeno no lista expedientes", foreignList.data.expedientes.length === 0);

  const png = tinyPng();
  const noUploadKey = await upload(propertyDossierId, "sin-clave.png", png, "", { cookie: cookies.advisor, jar: "advisor" });
  check("carga exige idempotencia", noUploadKey.status === 422 && noUploadKey.data.error.code === "invalid_idempotency_key");
  const badCategory = await upload(propertyDossierId, "categoria.png", png, `bad-cat-${suffix}`, { category: "factura", cookie: cookies.advisor, jar: "advisor" });
  check("rechaza categoría no canónica", badCategory.status === 422 && badCategory.data.error.code === "invalid_category");
  const spoofed = await upload(propertyDossierId, "fraude.png", Buffer.from("<html>no es imagen</html>"), `spoof-${suffix}`, { cookie: cookies.advisor, jar: "advisor" });
  check("rechaza contenido que no coincide con extensión", spoofed.status === 422 && spoofed.data.error.code === "unsupported_content");
  const badExtension = await upload(propertyDossierId, "archivo.exe", png, `ext-${suffix}`, { cookie: cookies.advisor, jar: "advisor" });
  check("rechaza extensión prohibida", badExtension.status === 422 && badExtension.data.error.code === "invalid_extension");
  const empty = await upload(propertyDossierId, "vacio.pdf", Buffer.alloc(0), `empty-${suffix}`, { cookie: cookies.advisor, jar: "advisor" });
  check("rechaza archivo vacío", empty.status === 422 && empty.data.error.code === "invalid_size");

  const uploadKey = `doc-upload-${suffix}`;
  const uploaded = await upload(propertyDossierId, "identificacion.png", png, uploadKey, { category: "identificacion", cookie: cookies.advisor, jar: "advisor" });
  check("carga real usa resolvedor privado correcto", uploaded.status === 201, uploaded);
  documentId = uploaded.data.documentId;
  const uploadReplay = await upload(propertyDossierId, "identificacion.png", png, uploadKey, { category: "identificacion", cookie: cookies.advisor, jar: "advisor" });
  check("repetición de carga no duplica archivo", uploadReplay.status === 200 && uploadReplay.data.documentId === documentId && uploadReplay.data.replayed);
  const uploadConflict = await upload(propertyDossierId, "identificacion.png", Buffer.concat([png, Buffer.from("otro")]), uploadKey, { category: "identificacion", cookie: cookies.advisor, jar: "advisor" });
  check("clave de carga con otros bytes se rechaza", uploadConflict.status === 409 && uploadConflict.data.error.code === "idempotency_conflict");
  const concurrentUploads = await Promise.all([
    upload(propertyDossierId, "concurrente.png", png, `doc-concurrent-${suffix}`, { cookie: cookies.advisor, jar: "advisor" }),
    upload(propertyDossierId, "concurrente.png", png, `doc-concurrent-${suffix}`, { cookie: cookies.advisor, jar: "advisor" }),
  ]);
  check("cargas concurrentes con misma clave crean un documento", concurrentUploads.filter((item) => item.status === 201).length === 1 && concurrentUploads.filter((item) => item.status === 200).length === 1);

  const [docRow] = await sql`SELECT storage_key, mime_type, size_bytes, sha256, uploaded_by FROM expediente_documento WHERE id = ${documentId}`;
  storageKey = docRow?.storage_key;
  check("metadatos documentales salen de bytes reales", docRow?.mime_type === "image/png" && Number(docRow?.size_bytes) === png.length && docRow?.sha256 === createHash("sha256").update(png).digest("hex") && docRow?.uploaded_by === advisorId, docRow);
  const absolute = join(mediaDir, organizationId, ...storageKey.split("/"));
  const fileStat = await stat(absolute);
  check("archivo privado existe con permisos restrictivos", fileStat.isFile() && fileStat.size === png.length && (fileStat.mode & 0o077) === 0, { mode: (fileStat.mode & 0o777).toString(8) });

  const downloaded = await content(documentId, cookies.advisor);
  check("descarga autenticada devuelve bytes exactos", downloaded.status === 200 && downloaded.bytes.equals(png) && downloaded.headers.get("content-type") === "image/png");
  check("respuesta privada no permite caché pública", downloaded.headers.get("cache-control") === "private, no-store" && downloaded.headers.get("x-content-type-options") === "nosniff" && downloaded.headers.get("content-disposition")?.startsWith("inline"));
  const forbiddenContent = await content(documentId, cookies.other);
  check("asesor no asignado no descarga", forbiddenContent.status === 403);
  const foreignContent = await content(documentId, cookies.foreign);
  check("tenant ajeno no confirma ni descarga documento", foreignContent.status === 404);
  check("documento privado exige sesión", (await content(documentId, "")).status === 401);
  const publicPath = await fetch(`${base}/api/media/public/${organizationId}/${storageKey}`);
  check("ruta pública nunca sirve expedientes", publicPath.status === 404);
  await publicPath.arrayBuffer();
  const forbiddenUpload = await upload(propertyDossierId, "ajeno.png", png, `other-upload-${suffix}`, { cookie: cookies.other, jar: "other" });
  check("asesor no asignado no sube documentos", forbiddenUpload.status === 403);

  const advisorReview = await patch(`/api/expedientes/documentos/${documentId}/estado`, { status: "aprobado" }, `advisor-review-${suffix}`, { cookie: cookies.advisor, jar: "advisor" });
  check("asesor no aprueba documentos", advisorReview.status === 403);
  const noReviewKey = await request(`/api/expedientes/documentos/${documentId}/estado`, { method: "PATCH", body: { status: "aprobado" } });
  check("revisión exige idempotencia", noReviewKey.status === 422 && noReviewKey.data.error.code === "invalid_idempotency_key");
  const rejectWithoutNotes = await patch(`/api/expedientes/documentos/${documentId}/estado`, { status: "rechazado" }, `reject-empty-${suffix}`);
  check("rechazo exige comentario", rejectWithoutNotes.status === 422 && rejectWithoutNotes.data.error.code === "notes_required");
  const approveKey = `approve-${suffix}`;
  const approved = await patch(`/api/expedientes/documentos/${documentId}/estado`, { status: "aprobado", notes: "Identificación verificada" }, approveKey);
  check("administrador aprueba con comentario", approved.status === 200);
  const approveReplay = await patch(`/api/expedientes/documentos/${documentId}/estado`, { status: "aprobado", notes: "Identificación verificada" }, approveKey);
  check("revisión aprobada es idempotente", approveReplay.status === 200 && approveReplay.data.replayed);
  const approveConflict = await patch(`/api/expedientes/documentos/${documentId}/estado`, { status: "aprobado", notes: "Otro comentario" }, approveKey);
  check("revisión con mismos clave y otros datos falla", approveConflict.status === 409 && approveConflict.data.error.code === "idempotency_conflict");
  const rejected = await patch(`/api/expedientes/documentos/${documentId}/estado`, { status: "rechazado", notes: "La imagen está cortada" }, `reject-${suffix}`);
  check("administrador rechaza con motivo", rejected.status === 200);
  const reviewWithoutNotes = await patch(`/api/expedientes/documentos/${documentId}/estado`, { status: "en_revision" }, `review-no-notes-${suffix}`);
  check("revisión sin comentario conserva el anterior", reviewWithoutNotes.status === 200);

  const afterReview = await request("/api/expedientes");
  const reviewedDoc = afterReview.data.expedientes.find((item) => item.id === propertyDossierId)?.documents.find((item) => item.id === documentId);
  check("listado refleja estado, notas y responsable real", reviewedDoc?.status === "en_revision" && reviewedDoc?.notes === "La imagen está cortada" && reviewedDoc?.uploaderName === "Asesor expedientes E2E" && reviewedDoc?.sizeBytes === png.length);
  check("historial append-only conserva carga y revisiones", reviewedDoc?.events.length === 4 && reviewedDoc.events.some((event) => event.eventType === "documento_subido") && reviewedDoc.events.filter((event) => event.eventType === "documento_estado_actualizado").length === 3, reviewedDoc?.events);
  const [eventCount] = await sql`SELECT count(*)::int AS count FROM expediente_documento_evento WHERE documento_id = ${documentId}`;
  check("historial persiste en PostgreSQL", eventCount?.count === 4);
  const [audit] = await sql`SELECT count(*)::int AS allowed FROM acceso_bitacora WHERE organization_id = ${organizationId} AND resource_id = ${documentId} AND result = 'permitido'`;
  const [deniedAudit] = await sql`SELECT count(*)::int AS denied FROM acceso_bitacora WHERE resource_id = ${documentId} AND result = 'denegado'`;
  check("accesos permitidos y denegados quedan auditados", audit?.allowed >= 1 && deniedAudit?.denied >= 2, { allowed: audit?.allowed, denied: deniedAudit?.denied });

  const [tampered] = await sql`SELECT storage_key FROM expediente_documento WHERE id = ${documentId}`;
  const tamperedPath = join(process.env.MEDIA_DIR ?? "/data/media", organizationId, ...tampered.storage_key.split("/"));
  const { writeFile } = await import("node:fs/promises");
  await writeFile(tamperedPath, Buffer.concat([png, Buffer.from("alterado")]));
  const integrity = await content(documentId);
  check("descarga detecta alteración de integridad", integrity.status === 409 && integrity.headers.get("content-type")?.includes("application/json"));
  await writeFile(tamperedPath, png, { mode: 0o600 });
  check("archivo restaurado vuelve a pasar integridad", (await content(documentId)).status === 200);

  const filesBefore = await readdir(dirname(absolute));
  await sql.unsafe(`CREATE OR REPLACE FUNCTION reject_e2e_expediente_document() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.organization_id = '${organizationId}' THEN RAISE EXCEPTION 'fallo e2e controlado'; END IF; RETURN NEW; END $$`);
  await sql.unsafe("DROP TRIGGER IF EXISTS reject_e2e_expediente_document_trigger ON expediente_documento");
  await sql.unsafe("CREATE TRIGGER reject_e2e_expediente_document_trigger BEFORE INSERT ON expediente_documento FOR EACH ROW EXECUTE FUNCTION reject_e2e_expediente_document()");
  const failedInsert = await upload(propertyDossierId, "rollback.png", png, `rollback-${suffix}`, { cookie: cookies.advisor, jar: "advisor" });
  check("fallo de BD no reporta carga exitosa", failedInsert.status === 500);
  const filesAfter = await readdir(dirname(absolute));
  check("fallo de BD limpia el archivo escrito", filesBefore.length === filesAfter.length && !filesAfter.some((name) => name.includes("rollback")));
  await sql.unsafe("DROP TRIGGER IF EXISTS reject_e2e_expediente_document_trigger ON expediente_documento");
  await sql.unsafe("DROP FUNCTION IF EXISTS reject_e2e_expediente_document()");

  const pdfBytes = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
  const pdfUpload = await upload(contractDossierId, "contrato.pdf", pdfBytes, `pdf-${suffix}`, { category: "contrato", cookie: cookies.advisor, jar: "advisor" });
  check("carga PDF en expediente contractual", pdfUpload.status === 201);
  const pdfContent = await content(pdfUpload.data.documentId);
  check("PDF se entrega como adjunto autenticado", pdfContent.status === 200 && pdfContent.bytes.equals(pdfBytes) && pdfContent.headers.get("content-disposition")?.startsWith("attachment"));

  console.log(`\nExpedientes E2E: ${checks} comprobaciones correctas en zorro_test.`);
} finally {
  await sql.unsafe("DROP TRIGGER IF EXISTS reject_e2e_expediente_document_trigger ON expediente_documento").catch(() => undefined);
  await sql.unsafe("DROP FUNCTION IF EXISTS reject_e2e_expediente_document()").catch(() => undefined);
  await sql.end();
}

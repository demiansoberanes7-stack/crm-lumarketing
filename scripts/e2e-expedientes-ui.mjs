/** Regresión de la UI real de expedientes contra HTTP, PostgreSQL y disco aislados. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import postgres from "postgres";
import { chromium } from "playwright";

const base = process.env.APP_BASE_URL ?? "http://127.0.0.1:3100";
const host = new URL(base).hostname;
assert(["localhost", "127.0.0.1", "::1"].includes(host), "La prueba de UI sólo corre en local");
assert(process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === "/zorro_test", "Esta prueba requiere DATABASE_URL apuntando a /zorro_test");

const sql = postgres(process.env.DATABASE_URL, { max: 2 });
const suffix = `${Date.now().toString(36)}${randomUUID().slice(0, 4)}`;
const password = "password-e2e-123";
const passwordHash = await hashPassword(password);
const ownerEmail = `owner-exp-ui-${suffix}@zorro.test`;
const advisorEmail = `advisor-exp-ui-${suffix}@zorro.test`;
const otherEmail = `other-exp-ui-${suffix}@zorro.test`;
const dossierTitle = `Expediente UI ${suffix}`;
const propertyAddress = `Calle documentos UI ${suffix}`;
const firstFileName = `identificacion-${suffix}.png`;
const secondFileName = `comprobante-${suffix}.png`;
const screenshots = process.env.E2E_SCREENSHOT_DIR ?? "/tmp/lumark-expedientes-ui";
const mediaDir = resolve(process.env.MEDIA_DIR ?? "./.dev-media");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7p8AAAAASUVORK5CYII=", "base64");
mkdirSync(screenshots, { recursive: true });
let checks = 0;
let ownerId;
let advisorId;
let otherAdvisorId;
let organizationId;
let propertyId;
let contactId;
let dossierId;
let firstDocumentId;
let secondDocumentId;

function check(name, condition, detail = "") {
  assert.ok(condition, `${name}${detail ? ` — ${JSON.stringify(detail)}` : ""}`);
  checks++;
  console.log(`OK ${name}`);
}

async function createPrincipal(email, name, organizationName) {
  const userId = randomUUID();
  const orgId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${userId}, ${name}, ${email}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO organization (id, name, slug, created_at)
      VALUES (${orgId}, ${organizationName}, ${`e2e-exp-ui-${suffix}-${userId.slice(0, 8)}`}, now())`;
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

async function waitForServer() {
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch { /* el servidor todavía está levantando */ }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("El servidor aislado no estuvo disponible");
}

let ownerCookie = "";
async function api(path, { method = "GET", body, headers = {} } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      origin: base,
      ...(ownerCookie ? { cookie: ownerCookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookies = response.headers.getSetCookie();
  if (setCookies.length) ownerCookie = setCookies.map((item) => item.split(";")[0]).join("; ");
  const data = await response.json().catch(() => null);
  assert(response.ok, `${method} ${path}: ${response.status} ${JSON.stringify(data)}`);
  return data;
}

async function loginUi(page, email) {
  await page.goto(`${base}/login`);
  await page.getByLabel("Correo", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  const pending = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/auth/sign-in/email");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  const response = await pending;
  const data = await response.json().catch(() => null);
  check(`login UI ${email}`, response.ok(), { status: response.status(), data });
  await page.waitForURL((url) => url.pathname !== "/login");
}

async function submitDialog(page, title, buttonName, path, method) {
  const dialog = page.getByRole("dialog", { name: title, exact: true });
  await dialog.waitFor({ state: "visible" });
  const pending = page.waitForResponse((response) =>
    new URL(response.url()).pathname === path && response.request().method() === method,
  );
  await dialog.getByRole("button", { name: buttonName, exact: true }).click();
  const response = await pending;
  const data = await response.json().catch(() => null);
  assert(response.ok(), `${method} ${path}: ${response.status()} ${JSON.stringify(data)}`);
  await dialog.waitFor({ state: "hidden" });
  return data;
}

async function uploadFromUi(page, name, category) {
  await page.getByRole("button", { name: `Agregar documento a ${dossierTitle}`, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Cargar documento privado", exact: true });
  await dialog.getByLabel("Archivo *", { exact: false }).setInputFiles({ name, mimeType: "image/png", buffer: png });
  await dialog.locator("select").selectOption(category);
  const realSize = await dialog.getByText("68 B", { exact: true }).waitFor().then(() => true);
  check(`selector muestra tamaño real de ${name}`, realSize);
  const data = await submitDialog(page, "Cargar documento privado", "Cargar documento", `/api/expedientes/${dossierId}/documentos`, "POST");
  await documentRow(page, name).waitFor();
  return data.documentId;
}

function documentRow(page, name) {
  return page.locator("li").filter({ hasText: name }).first();
}

async function reviewFromUi(page, name, status, notes, expectedPath) {
  const row = documentRow(page, name);
  await row.getByRole("button", { name: "Revisar", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Revisar documento", exact: true });
  await dialog.locator("select").first().selectOption(status);
  if (notes !== null) await dialog.getByLabel(/Comentarios de revisión/).fill(notes);
  if (expectedPath) return submitDialog(page, "Revisar documento", "Registrar revisión", expectedPath, "PATCH");
  await dialog.getByRole("button", { name: "Registrar revisión", exact: true }).click();
  await dialog.getByRole("alert").waitFor();
  return null;
}

const browser = await chromium.launch({ headless: true, channel: "chrome" });
const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 1050 }, acceptDownloads: true });
const advisorContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const otherContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ownerContext.newPage();
const advisorPage = await advisorContext.newPage();
const otherPage = await otherContext.newPage();
for (const current of [page, advisorPage, otherPage]) {
  current.setDefaultTimeout(30000);
  current.setDefaultNavigationTimeout(60000);
}
const pageErrors = [];
for (const current of [page, advisorPage, otherPage]) current.on("pageerror", (error) => pageErrors.push(error.message));

try {
  await waitForServer();
  await sql`DELETE FROM rate_limit_bucket WHERE key LIKE '/sign-in/email:%' OR key LIKE '/sign-up/email:%'`;
  const owner = await createPrincipal(ownerEmail, "Owner expedientes UI", `Expedientes UI ${suffix}`);
  ownerId = owner.userId;
  organizationId = owner.organizationId;
  advisorId = await createAdvisor(advisorEmail, "Asesor documentos UI", organizationId);
  otherAdvisorId = await createAdvisor(otherEmail, "Asesor no asignado UI", organizationId);

  const signIn = await fetch(`${base}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { origin: base, "content-type": "application/json" },
    body: JSON.stringify({ email: ownerEmail, password }),
  });
  assert(signIn.ok, `No se pudo autenticar el owner para fixtures: ${signIn.status}`);
  ownerCookie = signIn.headers.getSetCookie().map((item) => item.split(";")[0]).join("; ");

  const property = await api("/api/propiedades", { method: "POST", body: {
    property: { code: `EUI-${suffix}`, type: "casa", address: propertyAddress, city: "Tijuana", neighborhood: "Centro UI" },
    listing: { operation: "venta", priceCents: 100_000_000, currency: "MXN" },
  } });
  propertyId = property.id;
  await api(`/api/propiedades/${propertyId}/asignaciones`, { method: "POST", body: { userId: advisorId } });
  const board = await api("/api/pipeline/board");
  const nuevo = board.stages.find((stage) => stage.stageKey === "nuevo");
  assert(nuevo, "Falta la etapa nuevo del pipeline");
  const contact = await api("/api/contacts", { method: "POST", body: {
    name: `Cliente documentos UI ${suffix}`,
    phone: `521664${(Date.now() % 10000000).toString().padStart(7, "0")}`,
    email: `cliente-exp-ui-${suffix}@example.test`,
    propertyId,
    advisorUserId: advisorId,
    stageId: nuevo.id,
    pipelineKey: "inmobiliario",
    amountCents: 100_000_000,
    currency: "MXN",
    source: "referido",
    medium: "otro",
  } });
  contactId = contact.contact.id;
  check("fixtures reales de propiedad, cliente y asignación", Boolean(propertyId && contactId && advisorId));

  const listing = await api(`/api/propiedades/${propertyId}/publicaciones`, { method: "POST", body: {
    operation: "renta", priceCents: 250_000, currency: "MXN",
  } });
  await api(`/api/publicaciones/${listing.listingId}/estado`, { method: "PATCH", body: {
    expectedStatus: "borrador", status: "activa", reason: null,
  } });
  const contract = await api("/api/rentas/contratos", { method: "POST", headers: { "Idempotency-Key": `contrato-ui-${suffix}` }, body: {
    propertyId,
    listingId: listing.listingId,
    tenantContactId: contactId,
    tenantName: `Inquilino documentos UI ${suffix}`,
    advisorUserId: advisorId,
    monthlyRentCents: 250_000,
    depositCents: 250_000,
    currency: "MXN",
    paymentDay: 1,
    startDate: "2026-11-28",
    endDate: "2027-11-28",
  } });
  check("contrato real disponible para expedientes", Boolean(contract.contractId));

  await loginUi(page, ownerEmail);
  await page.goto(`${base}/expedientes`);
  await page.getByRole("heading", { name: "Expedientes y documentos", exact: true }).waitFor();
  await page.getByText("Aún no hay expedientes", { exact: true }).waitFor();
  check("pantalla de expedientes carga estado vacío real", true);

  await page.getByRole("button", { name: "Nuevo expediente", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Nuevo expediente", exact: true });
  await dialog.getByLabel("Título del expediente", { exact: true }).fill(dossierTitle);
  await dialog.locator("select").nth(1).locator("option").first().waitFor({ state: "attached" });
  await dialog.locator("select").nth(2).locator("option").first().waitFor({ state: "attached" });
  await dialog.getByLabel(/^Asesor responsable/).selectOption(advisorId);
  const created = await submitDialog(page, "Nuevo expediente", "Crear expediente", "/api/expedientes", "POST");
  dossierId = created.id;
  await page.getByRole("heading", { name: dossierTitle, exact: true }).waitFor();
  const [dossierRow] = await sql`SELECT scope, property_id, advisor_user_id FROM expediente WHERE id = ${dossierId}`;
  check("alta desde UI separa expediente de propiedad y asesor", dossierRow?.scope === "propiedad" && dossierRow?.property_id === propertyId && dossierRow?.advisor_user_id === advisorId, dossierRow);
  await page.screenshot({ path: `${screenshots}/expediente-escritorio.png`, fullPage: true, animations: "disabled" });

  firstDocumentId = await uploadFromUi(page, firstFileName, "identificacion");
  const [firstRow] = await sql`SELECT mime_type, size_bytes, sha256, uploaded_by FROM expediente_documento WHERE id = ${firstDocumentId}`;
  check("carga desde UI conserva MIME, tamaño, hash y usuario", firstRow?.mime_type === "image/png" && Number(firstRow?.size_bytes) === png.length && firstRow?.sha256 === createHash("sha256").update(png).digest("hex") && firstRow?.uploaded_by === ownerId, firstRow);

  const previewPending = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/expedientes/documentos/${firstDocumentId}/contenido`);
  await page.getByRole("button", { name: `Vista previa de ${firstFileName}`, exact: true }).click();
  const previewResponse = await previewPending;
  dialog = page.getByRole("dialog", { name: firstFileName, exact: true });
  const preview = dialog.getByRole("img", { name: `Vista previa de ${firstFileName}`, exact: true });
  await preview.waitFor({ state: "visible" });
  const previewData = await preview.evaluate((image) => ({ src: image.getAttribute("src"), width: image.naturalWidth, height: image.naturalHeight }));
  check("vista previa usa blob autenticado y bytes reales", previewResponse.ok() && previewData.src?.startsWith("blob:") && previewData.width === 1 && previewData.height === 1, previewData);
  await dialog.getByRole("button", { name: "Cerrar ventana", exact: true }).click();

  const downloadPending = page.waitForEvent("download");
  await page.getByRole("button", { name: `Descargar ${firstFileName}`, exact: true }).click();
  const download = await downloadPending;
  const downloadedPath = await download.path();
  const downloadedBytes = await readFile(downloadedPath);
  check("descarga desde UI entrega el archivo exacto", download.suggestedFilename() === firstFileName && downloadedBytes.equals(png));

  await reviewFromUi(page, firstFileName, "Aprobado", "Identificación verificada desde UI", `/api/expedientes/documentos/${firstDocumentId}/estado`);
  await documentRow(page, firstFileName).getByText("Aprobado", { exact: true }).waitFor();
  check("aprobación desde UI actualiza estado persistente", true);
  await documentRow(page, firstFileName).getByRole("button", { name: "Revisar", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Revisar documento", exact: true });
  await dialog.getByText("Documento cargado", { exact: true }).waitFor();
  await dialog.getByText("Pendiente → Aprobado", { exact: true }).waitFor();
  await dialog.getByText("Identificación verificada desde UI", { exact: true }).waitFor();
  check("historial de UI muestra carga, transición y comentario", true);
  await dialog.getByRole("button", { name: "Cerrar ventana", exact: true }).click();

  secondDocumentId = await uploadFromUi(page, secondFileName, "comprobante");
  await documentRow(page, secondFileName).getByRole("button", { name: "Revisar", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Revisar documento", exact: true });
  await dialog.locator("select").first().selectOption("Rechazado");
  await dialog.getByRole("button", { name: "Registrar revisión", exact: true }).click();
  await dialog.getByRole("alert").waitFor();
  check("rechazo desde UI exige comentario", true);
  await dialog.getByLabel(/Comentarios de revisión/).fill("Comprobante ilegible");
  await submitDialog(page, "Revisar documento", "Registrar revisión", `/api/expedientes/documentos/${secondDocumentId}/estado`, "PATCH");
  await documentRow(page, secondFileName).getByText("Rechazado", { exact: true }).waitFor();
  check("rechazo con motivo desde UI actualiza estado", true);

  await page.reload();
  await page.getByRole("heading", { name: dossierTitle, exact: true }).waitFor();
  await documentRow(page, firstFileName).getByText("Aprobado", { exact: true }).waitFor();
  await documentRow(page, secondFileName).getByText("Rechazado", { exact: true }).waitFor();
  const [persisted] = await sql`SELECT status, notes FROM expediente_documento WHERE id = ${secondDocumentId}`;
  check("estados y comentarios persisten tras recargar", persisted?.status === "rechazado" && persisted?.notes === "Comprobante ilegible", persisted);
  const dossierCard = page.locator("section").filter({ has: page.getByRole("heading", { name: dossierTitle, exact: true }) });
  await dossierCard.screenshot({ path: `${screenshots}/expediente-documentos.png`, animations: "disabled" });

  await loginUi(advisorPage, advisorEmail);
  await advisorPage.goto(`${base}/expedientes`);
  await advisorPage.getByRole("heading", { name: dossierTitle, exact: true }).waitFor();
  check("asesor asignado abre sus expedientes", true);
  check("asesor no ve controles administrativos de revisión", await advisorPage.getByRole("button", { name: "Revisar", exact: true }).count() === 0);
  const advisorDownloadPending = advisorPage.waitForEvent("download");
  await advisorPage.getByRole("button", { name: `Descargar ${firstFileName}`, exact: true }).click();
  const advisorDownload = await advisorDownloadPending;
  const advisorDownloadedPath = await advisorDownload.path();
  check("asesor asignado descarga documento autorizado", (await readFile(advisorDownloadedPath)).equals(png));

  await loginUi(otherPage, otherEmail);
  await otherPage.goto(`${base}/expedientes`);
  await otherPage.getByText("Aún no hay expedientes", { exact: true }).waitFor();
  check("asesor no asignado no ve expedientes ajenos", true);

  const [storedDocument] = await sql`SELECT storage_key FROM expediente_documento WHERE id = ${firstDocumentId}`;
  const storedPath = join(mediaDir, organizationId, ...storedDocument.storage_key.split("/"));
  const storedStat = await stat(storedPath);
  check("archivo de UI permanece privado en disco", storedStat.isFile() && storedStat.size === png.length && (storedStat.mode & 0o077) === 0, { mode: (storedStat.mode & 0o777).toString(8) });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${screenshots}/expediente-movil.png`, fullPage: true, animations: "disabled" });
  await dossierCard.screenshot({ path: `${screenshots}/expediente-documentos-movil.png`, animations: "disabled" });
  const overflow = await page.evaluate(() => ({ width: window.innerWidth, scroll: document.documentElement.scrollWidth }));
  check("expedientes no desbordan viewport móvil", overflow.scroll <= overflow.width + 1, overflow);
  check("sin errores de ejecución React", pageErrors.length === 0, pageErrors);
  console.log(`\nExpedientes UI E2E: ${checks} comprobaciones correctas en zorro_test.`);
} finally {
  await ownerContext.close();
  await advisorContext.close();
  await otherContext.close();
  await browser.close();
  await sql.end();
}

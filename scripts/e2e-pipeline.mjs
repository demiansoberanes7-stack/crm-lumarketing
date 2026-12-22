/** Regresión del pipeline inmobiliario contra HTTP real y PostgreSQL aislada. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { hashPassword } from "better-auth/crypto";
import postgres from "postgres";

const base = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).pathname !== "/zorro_test") {
  throw new Error("Esta prueba requiere DATABASE_URL apuntando a la base aislada zorro_test");
}
const host = new URL(base).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host) && process.env.E2E_ALLOW_REMOTE !== "1") {
  throw new Error("La prueba sólo corre contra local salvo E2E_ALLOW_REMOTE=1");
}
const sql = postgres(process.env.DATABASE_URL, { max: 2 });
const suffix = Date.now().toString(36);
const password = "password-e2e-123";
const passwordHash = await hashPassword(password);
const ownerEmail = `owner-pipeline-${suffix}@zorro.test`;
const advisorEmail = `advisor-pipeline-${suffix}@zorro.test`;
const foreignEmail = `foreign-pipeline-${suffix}@zorro.test`;
let checks = 0;
let ownerCookie = "";
let advisorCookie = "";
let foreignCookie = "";
let ownerId;
let advisorId;
let orgId;
let foreignOrgId;
let propertyId;
let foreignPropertyId;
let firstLeadId;
let secondLeadId;
let firstContactId;
let foreignContactId;

function check(name, condition) {
  assert.ok(condition, name);
  checks++;
  console.log(`OK ${name}`);
}

async function request(path, { method = "GET", body, cookie = ownerCookie, jar = "owner" } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { origin: base, ...(cookie ? { cookie } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) {
    const value = cookies.map((item) => item.split(";")[0]).join("; ");
    if (jar === "advisor") advisorCookie = value;
    else if (jar === "foreign") foreignCookie = value;
    else ownerCookie = value;
  }
  return { status: response.status, data: await response.json().catch(() => null) };
}

async function signIn(email, jar) {
  const result = await request("/api/auth/sign-in/email", { method: "POST", cookie: "", jar, body: { email, password } });
  check(`login ${email}`, result.status === 200);
  return result.data.user.id;
}

async function createOwner(email, name, organizationName) {
  const userId = randomUUID();
  const organizationId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${userId}, ${name}, ${email}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO organization (id, name, slug, created_at)
      VALUES (${organizationId}, ${organizationName}, ${`e2e-${suffix}-${userId.slice(0, 8)}`}, now())`;
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${organizationId}, ${userId}, 'owner', now())`;
  });
  return { userId, organizationId };
}

try {
  let unauthenticatedStatus = 0;
  for (let attempt = 0; attempt < 90 && unauthenticatedStatus !== 401; attempt++) {
    const probe = await fetch(`${base}/api/pipeline/board`);
    unauthenticatedStatus = probe.status;
    await probe.arrayBuffer();
    if (unauthenticatedStatus !== 401) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  check("pipeline requiere sesión", unauthenticatedStatus === 401);
  await sql`DELETE FROM rate_limit_bucket WHERE key LIKE '/sign-in/email:%' OR key LIKE '/sign-up/email:%'`;

  const owner = await createOwner(ownerEmail, "Owner pipeline E2E", `Negocio pipeline ${suffix}`);
  ownerId = owner.userId;
  orgId = owner.organizationId;
  advisorId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${advisorId}, 'Asesor pipeline E2E', ${advisorEmail}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${advisorId}, 'credential', ${advisorId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${orgId}, ${advisorId}, 'member', now())`;
  });
  const foreign = await createOwner(foreignEmail, "Owner ajeno pipeline", `Negocio ajeno pipeline ${suffix}`);
  foreignOrgId = foreign.organizationId;
  await signIn(ownerEmail, "owner");
  await signIn(advisorEmail, "advisor");
  await signIn(foreignEmail, "foreign");

  const foreignProperty = await request("/api/propiedades", { cookie: foreignCookie, method: "POST", body: {
    property: { code: `EXT-PIPE-${suffix}`, type: "casa", address: "Calle externa", city: "Tijuana", neighborhood: "Externa" },
    listing: { operation: "venta", priceCents: 100_000_000, currency: "MXN" },
  } });
  check("crear propiedad en tenant ajeno", foreignProperty.status === 201);
  foreignPropertyId = foreignProperty.data.id;

  const property = await request("/api/propiedades", { method: "POST", body: {
    property: { code: `PIPE-${suffix}`, type: "casa", address: `Calle pipeline ${suffix}`, city: "Tijuana", neighborhood: "Centro" },
    listing: { operation: "venta", priceCents: 250_000_000, currency: "USD" },
  } });
  check("crear propiedad para oportunidades", property.status === 201);
  propertyId = property.data.id;

  const ownerBoard = await request("/api/pipeline/board");
  check("board aprovisiona siete etapas inmobiliarias", ownerBoard.status === 200 && ownerBoard.data.stages.length === 7 && ownerBoard.data.stages.every((stage) => stage.pipelineKey === "inmobiliario"));
  const nuevo = ownerBoard.data.stages.find((stage) => stage.stageKey === "nuevo");
  const contactado = ownerBoard.data.stages.find((stage) => stage.stageKey === "contactado");
  const oferta = ownerBoard.data.stages.find((stage) => stage.stageKey === "oferta");
  const foreignBoard = await request("/api/pipeline/board", { cookie: foreignCookie });
  const foreignStage = foreignBoard.data.stages.find((stage) => stage.stageKey === "nuevo");

  const first = await request("/api/contacts", { method: "POST", body: {
    name: `Prospecto pipeline ${suffix}`, phone: `521664${suffix.replace(/\D/g, "").padEnd(7, "0").slice(-7)}`,
    email: `prospecto-${suffix}@example.test`, propertyId, advisorUserId: advisorId, stageId: nuevo.id,
    pipelineKey: "inmobiliario", amountCents: 250_000_000, currency: "USD", source: "anuncio",
    medium: "red_social", mediumDetail: "whatsapp",
  } });
  check("crear contacto y lead con propiedad, monto y asesor", first.status === 201 && Boolean(first.data.lead?.id));
  firstLeadId = first.data.lead.id;
  firstContactId = first.data.contact.id;

  const second = await request("/api/contacts", { method: "POST", body: {
    name: `Prospecto privado ${suffix}`, phone: `521664${(Date.now() % 10000000).toString().padStart(7, "0")}`,
    advisorUserId: ownerId, stageId: nuevo.id, pipelineKey: "inmobiliario", amountCents: 950_000, currency: "MXN", source: "referido", medium: "otro",
  } });
  check("crear segunda oportunidad de otro asesor", second.status === 201);
  secondLeadId = second.data.lead.id;

  const privateOpportunity = await request("/api/pipeline/leads", { method: "POST", body: {
    contactId: firstContactId, stageId: nuevo.id, pipelineKey: "inmobiliario", propertyId,
    advisorUserId: ownerId, amountCents: 123_456, currency: "MXN",
  } });
  check("un contacto admite otra oportunidad sin reutilizar la primera", privateOpportunity.status === 201 && privateOpportunity.data.lead.id !== firstLeadId);

  const ownerAfterCreate = await request("/api/pipeline/board");
  const boardLead = ownerAfterCreate.data.leads.find((lead) => lead.id === firstLeadId);
  check("board conserva etapa, propiedad, USD y asignación real", boardLead?.stageKey === "nuevo" && boardLead.propertyId === propertyId && boardLead.amountCents === 250_000_000 && boardLead.currency === "USD" && boardLead.advisorUserId === advisorId);
  const advisorBoard = await request("/api/pipeline/board", { cookie: advisorCookie });
  check("asesor sólo ve su oportunidad", advisorBoard.data.leads.some((lead) => lead.id === firstLeadId) && !advisorBoard.data.leads.some((lead) => lead.id === secondLeadId));
  check("asesor no puede leer lead no asignado", (await request(`/api/leads/${secondLeadId}`, { cookie: advisorCookie })).status === 403);
  check("asesor no puede editar lead no asignado", (await request(`/api/pipeline/leads/${secondLeadId}`, { cookie: advisorCookie, method: "PATCH", body: { amountCents: 1 } })).status === 403);
  check("asesor no puede archivar lead no asignado", (await request(`/api/pipeline/leads/${secondLeadId}`, { cookie: advisorCookie, method: "DELETE" })).status === 403);
  check("tenant ajeno no puede archivar el lead", (await request(`/api/pipeline/leads/${firstLeadId}`, { cookie: foreignCookie, method: "DELETE" })).status === 404);
  check("asesor no puede administrar etapas", (await request("/api/pipeline/stages", { cookie: advisorCookie, method: "POST", body: { name: "Etapa prohibida" } })).status === 403);
  check("no asigna miembros de otro tenant", (await request(`/api/leads/${firstLeadId}/asignar`, { method: "PATCH", body: { userId: foreign.userId } })).status === 422);
  check("rechaza moneda no soportada", (await request(`/api/pipeline/leads/${firstLeadId}`, { method: "PATCH", body: { currency: "EUR" } })).status === 422);
  check("rechaza mover a una etapa de otro tenant", (await request(`/api/pipeline/leads/${firstLeadId}`, { method: "PATCH", body: { stageId: foreignStage.id } })).status === 422);

  const badStage = await request("/api/contacts", { method: "POST", body: { name: "Stage externo", phone: `521665${Date.now() % 10000000}`, advisorUserId: advisorId, stageId: foreignStage.id, pipelineKey: "inmobiliario", source: "otro", medium: "otro" } });
  check("rechaza etapa de otro tenant", badStage.status === 422);
  const badProperty = await request("/api/contacts", { method: "POST", body: { name: "Propiedad externa", phone: `521666${Date.now() % 10000000}`, propertyId: foreignPropertyId, advisorUserId: advisorId, stageId: nuevo.id, pipelineKey: "inmobiliario", source: "otro", medium: "otro" } });
  check("rechaza propiedad de otro tenant", badProperty.status === 422);

  const invalidJump = await request(`/api/leads/${firstLeadId}/avanzar`, { cookie: advisorCookie, method: "POST", body: { toStageKey: "oferta" } });
  check("rechaza salto de etapa", invalidJump.status === 422);
  const noReason = await request(`/api/leads/${firstLeadId}/perder`, { cookie: advisorCookie, method: "POST", body: {} });
  check("pérdida exige motivo", noReason.status === 422);
  const moved = await request(`/api/leads/${firstLeadId}/avanzar`, { cookie: advisorCookie, method: "POST", body: { toStageKey: "contactado" } });
  check("avance secuencial del asesor persiste", moved.status === 200 && moved.data.lead.stageId === contactado.id);

  const advisorContactDetail = await request(`/api/contacts/${firstContactId}`, { cookie: advisorCookie });
  const advisorContact = advisorContactDetail.data.contact;
  check("detalle de contacto no revela la oportunidad privada del dueño", advisorContactDetail.status === 200 && advisorContactDetail.data.lead?.id === firstLeadId && advisorContactDetail.data.stage?.name === "Contactado" && advisorContact.amountCents === 250_000_000);
  const advisorContacts = await request(`/api/contacts?q=Prospecto%20pipeline%20${suffix}`, { cookie: advisorCookie });
  const listedContact = advisorContacts.data.contacts.find((contact) => contact.id === firstContactId);
  check("listado de contactos respeta la oportunidad asignada", listedContact?.stageName === "Contactado" && listedContact.amountCents === 250_000_000);

  const note = await request(`/api/contacts/${firstContactId}/notes`, { method: "POST", body: { body: "Seguimiento real desde E2E" } });
  check("nota se guarda en PostgreSQL", note.status === 201 || note.status === 200);
  const detail = await request(`/api/leads/${firstLeadId}`);
  check("detalle incluye notas e historial reales", detail.status === 200 && detail.data.notes.some((item) => (item.body ?? item.text) === "Seguimiento real desde E2E") && detail.data.history.length >= 2);

  const reassigned = await request(`/api/leads/${firstLeadId}/asignar`, { method: "PATCH", body: { userId: ownerId } });
  check("admin reasigna oportunidad", reassigned.status === 200);
  const advisorAfterReassign = await request("/api/pipeline/board", { cookie: advisorCookie });
  check("reasignación retira lead del tablero del asesor", !advisorAfterReassign.data.leads.some((lead) => lead.id === firstLeadId));
  check("reasignación revoca escritura del asesor anterior", (await request(`/api/pipeline/leads/${firstLeadId}`, { cookie: advisorCookie, method: "PATCH", body: { amountCents: 1 } })).status === 403);
  const restored = await request(`/api/leads/${firstLeadId}/asignar`, { method: "PATCH", body: { userId: advisorId } });
  check("admin restaura asignación", restored.status === 200);

  if (process.env.E2E_BROWSER === "1") {
    const { chromium } = await import("playwright");
    const systemChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const browser = await chromium.launch({ headless: true, ...(existsSync(systemChrome) ? { executablePath: systemChrome } : {}) });
    try {
      const context = await browser.newContext();
      context.setDefaultTimeout(120000);
      context.setDefaultNavigationTimeout(180000);
      await context.addCookies(ownerCookie.split("; ").map((pair) => { const index = pair.indexOf("="); return { name: pair.slice(0, index), value: pair.slice(index + 1), url: base }; }));
      const page = await context.newPage();
      await page.goto(`${base}/pipeline`, { waitUntil: "domcontentloaded" });
      await page.getByText(`Prospecto pipeline ${suffix}`, { exact: true }).first().waitFor({ timeout: 120000 });
      check("UI muestra lead persistido", await page.getByText(`Prospecto pipeline ${suffix}`, { exact: true }).first().isVisible());
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByText(`Prospecto pipeline ${suffix}`, { exact: true }).first().waitFor({ timeout: 120000 });
      check("UI conserva pipeline tras recargar", await page.getByText(/250,000,000|2,500,000/).first().isVisible());

      await page.getByRole("button", { name: /Pipeline General/ }).click();
      await page.getByRole("button", { name: "Gestionar etapas" }).click();
      const manager = page.getByRole("dialog", { name: "Etapas del pipeline" });
      await manager.waitFor();
      check("UI no ofrece eliminar etapas canónicas", await manager.getByRole("button", { name: /Eliminar etapa/ }).count() === 0);
      const customStageName = `Etapa UI ${suffix}`;
      const createResponse = page.waitForResponse((response) => response.url().endsWith("/api/pipeline/stages") && response.request().method() === "POST");
      await manager.getByPlaceholder("Nueva etapa…").fill(customStageName);
      await manager.getByRole("button", { name: "Agregar" }).click();
      const createdStageResponse = await createResponse;
      const createdStageBody = await createdStageResponse.json();
      check("UI crea la etapa en el pipeline que muestra", createdStageResponse.status() === 201 && createdStageBody.stage.pipelineKey === "inmobiliario");
      const createdStageInput = manager.getByRole("textbox", { name: `Nombre de la etapa ${customStageName}` });
      await createdStageInput.waitFor({ timeout: 15000 });
      check("UI confirma la etapa persistida", await createdStageInput.inputValue() === customStageName);
      await manager.getByRole("button", { name: "Cerrar" }).click();

      await page.getByRole("button", { name: "Gestionar etapas" }).click();
      const reorderResponse = page.waitForResponse((response) => response.url().endsWith("/api/pipeline/stages/reorder") && response.request().method() === "POST");
      await manager.getByRole("button", { name: "Bajar Nuevo" }).click();
      const reordered = await reorderResponse;
      check("UI reordena mediante una operación atómica", reordered.status() === 200);
      await manager.getByRole("button", { name: "Cerrar" }).click();
      const boardWithCustom = await request("/api/pipeline/board");
      const uiStage = boardWithCustom.data.stages.find((stage) => stage.name === customStageName);
      const reorderedNuevo = boardWithCustom.data.stages.find((stage) => stage.stageKey === "nuevo");
      check("el tablero lee las etapas creadas y reordenadas", boardWithCustom.data.stages.length === 8 && uiStage?.pipelineKey === "inmobiliario" && reorderedNuevo?.position === 1);
      await request(`/api/pipeline/stages/${uiStage.id}`, { method: "DELETE" });

      const advisorContext = await browser.newContext();
      advisorContext.setDefaultTimeout(120000);
      advisorContext.setDefaultNavigationTimeout(180000);
      await advisorContext.addCookies(advisorCookie.split("; ").map((pair) => { const index = pair.indexOf("="); return { name: pair.slice(0, index), value: pair.slice(index + 1), url: base }; }));
      const advisorPage = await advisorContext.newPage();
      await advisorPage.goto(`${base}/pipeline`, { waitUntil: "domcontentloaded" });
      await advisorPage.getByRole("button", { name: /Pipeline General/ }).click();
      await advisorPage.getByText(`Prospecto pipeline ${suffix}`, { exact: true }).first().waitFor({ timeout: 120000 });
      check("UI oculta administración de etapas al asesor", await advisorPage.getByRole("button", { name: "Gestionar etapas" }).count() === 0);
      await advisorContext.close();
    } finally {
      await browser.close();
    }
  }

  const foreignNote = await request(`/api/contacts/${firstContactId}/notes`, { cookie: foreignCookie, method: "POST", body: { body: "No autorizado" } });
  check("tenant ajeno no agrega notas", foreignNote.status === 404);
  const foreignDetail = await request(`/api/leads/${firstLeadId}`, { cookie: foreignCookie });
  check("tenant ajeno no lee el lead", foreignDetail.status === 404);

  const lost = await request(`/api/leads/${firstLeadId}/perder`, { cookie: advisorCookie, method: "POST", body: { lossReason: "precio", lossNote: "Fuera de presupuesto" } });
  check("pérdida con motivo persiste", lost.status === 200);
  const terminalMove = await request(`/api/leads/${firstLeadId}/avanzar`, { cookie: advisorCookie, method: "POST", body: { toStageKey: "visita_agendada" } });
  check("etapa terminal es inmutable", terminalMove.status === 409);

  const archived = await request(`/api/pipeline/leads/${firstLeadId}`, { cookie: advisorCookie, method: "DELETE" });
  check("el asesor archiva su oportunidad terminal", archived.status === 200);
  check("la oportunidad archivada desaparece del detalle", (await request(`/api/leads/${firstLeadId}`)).status === 404);
  const contactAfterArchive = await request(`/api/contacts/${firstContactId}`);
  check("archivar no borra el contacto físico", contactAfterArchive.status === 200 && contactAfterArchive.data.contact.id === firstContactId);
  const [archivedRow] = await sql`SELECT archived_at FROM lead WHERE id = ${firstLeadId}`;
  check("el archivo persiste sin eliminar el lead", Boolean(archivedRow?.archived_at));
  check("repetir el archivo es idempotente", (await request(`/api/pipeline/leads/${firstLeadId}`, { method: "DELETE" })).status === 200);

  const sequenceAdvisor = await request(`/api/leads/${secondLeadId}/asignar`, { method: "PATCH", body: { userId: advisorId } });
  const sequenceOwner = await request(`/api/leads/${secondLeadId}/asignar`, { method: "PATCH", body: { userId: ownerId } });
  check("reasignaciones rápidas persisten eventos distintos", sequenceAdvisor.status === 200 && sequenceOwner.status === 200 && sequenceAdvisor.data.assignment.id !== sequenceOwner.data.assignment.id);
  const assignmentEvents = await sql`SELECT id, assigned_user_id, sequence FROM lead_asignacion_evento WHERE lead_id = ${secondLeadId} ORDER BY sequence`;
  check("la secuencia de asignación es monotónica", assignmentEvents.length >= 3 && assignmentEvents.every((event, index) => index === 0 || Number(event.sequence) > Number(assignmentEvents[index - 1].sequence)) && assignmentEvents.at(-1)?.assigned_user_id === ownerId);
  await sql`UPDATE lead_asignacion_evento SET created_at = '2099-01-01T00:00:00Z' WHERE id = ${sequenceAdvisor.data.assignment.id}`;
  const ownerSequenceBoard = await request("/api/pipeline/board");
  const advisorSequenceBoard = await request("/api/pipeline/board", { cookie: advisorCookie });
  check("el ownership actual no depende de createdAt", ownerSequenceBoard.data.leads.some((lead) => lead.id === secondLeadId) && !advisorSequenceBoard.data.leads.some((lead) => lead.id === secondLeadId));

  check("asesor no puede borrar el contacto físico", (await request(`/api/contacts/${second.data.contact.id}`, { cookie: advisorCookie, method: "DELETE" })).status === 403);
  check("dueño puede borrar contacto y sus oportunidades", (await request(`/api/contacts/${second.data.contact.id}`, { method: "DELETE" })).status === 200);
  const deletedContactRows = await sql`SELECT id FROM contact WHERE id = ${second.data.contact.id}`;
  const deletedLeadRows = await sql`SELECT id FROM lead WHERE id = ${secondLeadId}`;
  check("el borrado administrativo se confirma en PostgreSQL", deletedContactRows.length === 0 && deletedLeadRows.length === 0);
  check("tenant ajeno no puede borrar el contacto", (await request(`/api/contacts/${firstContactId}`, { cookie: foreignCookie, method: "DELETE" })).status === 404);

  check("asesor no puede editar etapas", (await request(`/api/pipeline/stages/${nuevo.id}`, { cookie: advisorCookie, method: "PATCH", body: { name: "Nuevo indebido" } })).status === 403);
  check("etapa canónica conserva su tipo", (await request(`/api/pipeline/stages/${nuevo.id}`, { method: "PATCH", body: { kind: "qualified" } })).status === 409);
  check("etapa canónica no se puede eliminar", (await request(`/api/pipeline/stages/${nuevo.id}`, { method: "DELETE" })).status === 409);
  const sourceStage = await request("/api/pipeline/stages", { method: "POST", body: { name: `Origen ${suffix}`, pipelineKey: "general" } });
  const targetStage = await request("/api/pipeline/stages", { method: "POST", body: { name: `Destino ${suffix}`, pipelineKey: "general" } });
  check("admin crea etapas reales del pipeline general", sourceStage.status === 201 && targetStage.status === 201);
  const relocationContact = await request("/api/contacts", { method: "POST", body: {
    name: `Prospecto reubicación ${suffix}`, phone: `521667${Date.now() % 10000000}`,
    advisorUserId: ownerId, stageId: sourceStage.data.stage.id, pipelineKey: "general", source: "otro", medium: "otro",
  } });
  check("crear oportunidad en etapa general personalizada", relocationContact.status === 201);
  const relocationLeadId = relocationContact.data.lead.id;
  check("no elimina una etapa con tarjetas sin destino", (await request(`/api/pipeline/stages/${sourceStage.data.stage.id}`, { method: "DELETE" })).status === 409);
  check("rechaza reubicar entre pipelines", (await request(`/api/pipeline/stages/${sourceStage.data.stage.id}?moveTo=${nuevo.id}`, { method: "DELETE" })).status === 422);
  const [beforeRelocation] = await sql`SELECT stage_id FROM lead WHERE id = ${relocationLeadId}`;
  const [sourceAfterRejectedMove] = await sql`SELECT id FROM pipeline_stage WHERE id = ${sourceStage.data.stage.id}`;
  check("un destino inválido no mueve ni borra nada", beforeRelocation?.stage_id === sourceStage.data.stage.id && Boolean(sourceAfterRejectedMove));
  const relocation = await request(`/api/pipeline/stages/${sourceStage.data.stage.id}?moveTo=${targetStage.data.stage.id}`, { method: "DELETE" });
  check("reubicación y borrado de etapa se confirman juntos", relocation.status === 200 && relocation.data.movedLeads === 1);
  const [afterRelocation] = await sql`SELECT stage_id FROM lead WHERE id = ${relocationLeadId}`;
  const relocationHistory = await sql`SELECT id FROM lead_stage_event WHERE lead_id = ${relocationLeadId} AND from_stage_name = ${sourceStage.data.stage.name} AND to_stage_id = ${targetStage.data.stage.id}`;
  const [deletedSourceStage] = await sql`SELECT id FROM pipeline_stage WHERE id = ${sourceStage.data.stage.id}`;
  check("la tarjeta y su único evento quedan en la etapa destino", afterRelocation?.stage_id === targetStage.data.stage.id && relocationHistory.length === 1 && !deletedSourceStage);

  const concurrentContact = await request("/api/contacts", { method: "POST", body: {
    name: `Prospecto concurrencia ${suffix}`, phone: `521668${Date.now() % 10000000}`,
    advisorUserId: advisorId, stageId: nuevo.id, pipelineKey: "inmobiliario", source: "otro", medium: "otro",
  } });
  check("crear oportunidad para prueba de concurrencia", concurrentContact.status === 201);
  const concurrentLeadId = concurrentContact.data.lead.id;
  const concurrentMoves = await Promise.all([
    request(`/api/leads/${concurrentLeadId}/avanzar`, { cookie: advisorCookie, method: "POST", body: { toStageKey: "contactado" } }),
    request(`/api/leads/${concurrentLeadId}/avanzar`, { cookie: advisorCookie, method: "POST", body: { toStageKey: "contactado" } }),
  ]);
  const concurrentStatuses = concurrentMoves.map((result) => result.status).sort().join(",");
  check(`dos avances simultáneos dejan una sola transición (${concurrentStatuses})`, concurrentStatuses === "200,422");
  const [concurrentLead] = await sql`SELECT stage_id FROM lead WHERE id = ${concurrentLeadId}`;
  const concurrentHistory = await sql`SELECT id FROM lead_stage_event WHERE lead_id = ${concurrentLeadId} AND from_stage_id = ${nuevo.id} AND to_stage_id = ${contactado.id}`;
  check("la concurrencia no duplica etapa ni historial", concurrentLead?.stage_id === contactado.id && concurrentHistory.length === 1);

  const rollbackEmail = `rollback-${suffix}@example.test`;
  const rollbackPhone = `521669${Date.now() % 10000000}`;
  const leadCountBeforeRollback = await sql`SELECT count(*)::int AS n FROM lead WHERE contact_id = ${firstContactId}`;
  await sql.unsafe(`CREATE OR REPLACE FUNCTION reject_e2e_pipeline_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo transaccional E2E'; END; $$`);
  await sql.unsafe("DROP TRIGGER IF EXISTS reject_e2e_pipeline_history_trigger ON lead_stage_event");
  await sql.unsafe(`CREATE TRIGGER reject_e2e_pipeline_history_trigger BEFORE INSERT ON lead_stage_event FOR EACH ROW WHEN (NEW.organization_id = '${orgId}') EXECUTE FUNCTION reject_e2e_pipeline_history()`);
  try {
    const failedContact = await request("/api/contacts", { method: "POST", body: {
      name: `Rollback ${suffix}`, phone: rollbackPhone, email: rollbackEmail,
      advisorUserId: advisorId, stageId: nuevo.id, pipelineKey: "inmobiliario", source: "otro", medium: "otro",
    } });
    check("un fallo de historial devuelve error, no éxito simulado", failedContact.status === 500);
    const rolledBackContacts = await sql`SELECT id FROM contact WHERE email = ${rollbackEmail} OR phone = ${rollbackPhone}`;
    check("contacto, lead, asignación e historial revierten juntos", rolledBackContacts.length === 0);

    const failedSecondLead = await request("/api/pipeline/leads", { method: "POST", body: {
      contactId: firstContactId, stageId: nuevo.id, pipelineKey: "inmobiliario",
      advisorUserId: ownerId, email: rollbackEmail, amountCents: 999, currency: "MXN",
    } });
    check("fallar el alta también revierte el email actualizado", failedSecondLead.status === 500);
    const [contactAfterRollback] = await sql`SELECT email FROM contact WHERE id = ${firstContactId}`;
    const leadCountAfterRollback = await sql`SELECT count(*)::int AS n FROM lead WHERE contact_id = ${firstContactId}`;
    check("no queda email ni oportunidad parcial tras el rollback", contactAfterRollback?.email === `prospecto-${suffix}@example.test` && leadCountAfterRollback[0]?.n === leadCountBeforeRollback[0]?.n);
  } finally {
    await sql.unsafe("DROP TRIGGER IF EXISTS reject_e2e_pipeline_history_trigger ON lead_stage_event");
    await sql.unsafe("DROP FUNCTION IF EXISTS reject_e2e_pipeline_history()");
  }

  console.log(`Pipeline E2E: ${checks} comprobaciones correctas en zorro_test.`);
} finally {
  await sql.end();
}

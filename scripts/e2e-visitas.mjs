/** Regresión HTTP real de visitas + reservas contra PostgreSQL aislada. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { hashPassword } from "better-auth/crypto";
import postgres from "postgres";

const base = process.env.APP_BASE_URL ?? "http://localhost:3000";
const host = new URL(base).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host) && process.env.E2E_ALLOW_REMOTE !== "1") {
  throw new Error("La prueba sólo corre contra local salvo E2E_ALLOW_REMOTE=1");
}
if (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).pathname !== "/zorro_test") {
  throw new Error("Esta prueba requiere DATABASE_URL apuntando a la base aislada zorro_test");
}
const sql = postgres(process.env.DATABASE_URL, { max: 2 });
const suffix = Date.now().toString(36);
const password = "password-e2e-123";
const passwordHash = await hashPassword(password);
let ownerCookie = "";
let advisorCookie = "";
let foreignCookie = "";
let checks = 0;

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

async function makeUser(email, name, orgName, jar = "owner") {
  const userId = randomUUID();
  const organizationId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${userId}, ${name}, ${email}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO organization (id, name, slug, created_at)
      VALUES (${organizationId}, ${orgName}, ${`e2e-visitas-${suffix}-${userId.slice(0, 8)}`}, now())`;
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${organizationId}, ${userId}, 'owner', now())`;
  });
  const login = await request("/api/auth/sign-in/email", { method: "POST", cookie: "", jar, body: { email, password } });
  check(`login ${email}`, login.status === 200);
  return { userId, organizationId };
}

let owner;
let foreign;
let advisorId;
let propertyId;
let foreignPropertyId;
let leadId;
let contactId;
let visitId;
let bookingId;
let reservedStart;

try {
  let unauthenticatedStatus = 0;
  for (let attempt = 0; attempt < 90 && unauthenticatedStatus !== 401; attempt++) {
    const probe = await fetch(`${base}/api/visitas`);
    unauthenticatedStatus = probe.status;
    await probe.arrayBuffer();
    if (unauthenticatedStatus !== 401) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  check("visitas requiere sesión", unauthenticatedStatus === 401);
  await sql`DELETE FROM rate_limit_bucket WHERE key LIKE '/sign-in/email:%' OR key LIKE '/sign-up/email:%'`;
  owner = await makeUser(`owner-visitas-${suffix}@zorro.test`, "Owner visitas E2E", `Visitas ${suffix}`);
  foreign = await makeUser(`foreign-visitas-${suffix}@zorro.test`, "Foreign visitas E2E", `Visitas ajenas ${suffix}`, "foreign");
  await request("/api/auth/sign-in/email", { method: "POST", cookie: "", jar: "foreign", body: { email: `foreign-visitas-${suffix}@zorro.test`, password } });

  advisorId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${advisorId}, 'Asesor visitas E2E', ${`advisor-visitas-${suffix}@zorro.test`}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${advisorId}, 'credential', ${advisorId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${owner.organizationId}, ${advisorId}, 'member', now())`;
    await tx`INSERT INTO property (id, organization_id, code, type, address, city, neighborhood, created_at, updated_at)
      VALUES (${randomUUID()}, ${owner.organizationId}, ${`V-${suffix}`}, 'casa', 'Calle Visita 1', 'CDMX', 'Centro', now(), now())`;
    await tx`INSERT INTO property (id, organization_id, code, type, address, city, neighborhood, created_at, updated_at)
      VALUES (${randomUUID()}, ${foreign.organizationId}, ${`V-${suffix}`}, 'casa', 'Calle Ajena 1', 'CDMX', 'Centro', now(), now())`;
  });
  [propertyId, foreignPropertyId] = await Promise.all([
    sql`SELECT id FROM property WHERE organization_id = ${owner.organizationId} AND code = ${`V-${suffix}`}`,
    sql`SELECT id FROM property WHERE organization_id = ${foreign.organizationId} AND code = ${`V-${suffix}`}`,
  ]).then((rows) => rows.map((items) => items[0].id));
  await sql`INSERT INTO property_listing (id, organization_id, property_id, operation, price_cents, currency, status, created_at, updated_at)
    VALUES (${randomUUID()}, ${owner.organizationId}, ${propertyId}, 'venta', 250000000, 'MXN', 'activa', now(), now())`;

  const board = await request("/api/pipeline/board");
  check("provisiona etapas para la visita", board.status === 200 && board.data.stages.length >= 7);
  contactId = randomUUID();
  leadId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO contact (id, organization_id, channel, wa_identity, name, created_at, updated_at)
      VALUES (${contactId}, ${owner.organizationId}, 'whatsapp', ${`wa-${suffix}`}, 'Cliente visita E2E', now(), now())`;
    await tx`INSERT INTO lead (id, organization_id, contact_id, stage_id, property_id, position, created_at, updated_at)
      VALUES (${leadId}, ${owner.organizationId}, ${contactId}, ${board.data.stages[0].id}, ${propertyId}, 0, now(), now())`;
    await tx`INSERT INTO lead_asignacion_evento (id, organization_id, lead_id, assigned_user_id, assigned_by_user_id, created_at)
      VALUES (${randomUUID()}, ${owner.organizationId}, ${leadId}, ${owner.userId}, ${owner.userId}, now())`;
  });

  const calendarSetup = await request("/api/calendar/settings", {
    method: "PUT",
    body: {
      weeklyHours: {
        mon: [{ start: "09:00", end: "18:00" }],
        tue: [{ start: "09:00", end: "18:00" }],
        wed: [{ start: "09:00", end: "18:00" }],
        thu: [{ start: "09:00", end: "18:00" }],
        fri: [{ start: "09:00", end: "18:00" }],
        sat: [],
        sun: [],
      },
      slotMinutes: 60,
      bufferMinutes: 0,
      minNoticeHours: 0,
      maxDaysAhead: 60,
      timezone: "America/Mexico_City",
    },
  });
  check(`configura horario real del negocio para la prueba (${calendarSetup.status} ${JSON.stringify(calendarSetup.data)})`, calendarSetup.status === 200);

  const [fixtureLead] = await sql`SELECT property_id FROM lead WHERE id = ${leadId}`;
  check("la oportunidad conserva la propiedad del fixture", Boolean(propertyId) && fixtureLead?.property_id === propertyId);

  const from = new Date().toISOString().slice(0, 10);
  const to = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const availability = await request(`/api/calendar/availability?from=${from}&to=${to}&durationMinutes=60`, { cookie: advisorCookie || ownerCookie });
  const slot = availability.data?.slots?.[0];
  check("motor entrega un hueco real", availability.status === 200 && Boolean(slot?.startUtc));
  if (!slot) throw new Error("No hay huecos de prueba; configura horario en zorro_test");
  reservedStart = slot.startUtc;

  const foreignProperty = await request("/api/visitas", { method: "POST", body: { propertyId: foreignPropertyId, leadId, advisorUserId: advisorId, kind: "visita", scheduledAt: reservedStart, durationMinutes: 60 } });
  check("rechaza propiedad de otro tenant", foreignProperty.status === 404);
  const foreignLead = await request("/api/visitas", { method: "POST", body: { propertyId, leadId: randomUUID(), advisorUserId: advisorId, kind: "visita", scheduledAt: reservedStart, durationMinutes: 60 } });
  check("rechaza prospecto inexistente", foreignLead.status === 404);

  const created = await request("/api/visitas", { method: "POST", body: { propertyId, leadId, advisorUserId: advisorId, kind: "visita", scheduledAt: reservedStart, durationMinutes: 60, notes: "Visita E2E" } });
  check("crea visita con reserva real", created.status === 201 && Boolean(created.data.bookingId));
  visitId = created.data.id;
  bookingId = created.data.bookingId;
  const rows = await sql`SELECT v.booking_id, b.kind, b.status, b.scheduled_at, v.status AS visit_status
    FROM visita_inmobiliaria v JOIN booking b ON b.id = v.booking_id WHERE v.id = ${visitId}`;
  check("visita y booking session quedan enlazados", rows[0]?.kind === "session" && rows[0]?.booking_id === bookingId && rows[0]?.status === "agendada");

  const leadDetail = await request(`/api/leads/${leadId}`);
  check(`el detalle conserva la propiedad para la ruta heredada (${leadDetail.status} ${leadDetail.data?.propertyId})`, leadDetail.status === 200 && leadDetail.data?.propertyId === propertyId);

  const secondSlot = availability.data.slots[1];
  if (secondSlot) {
    const legacy = await request(`/api/leads/${leadId}/visita/booking`, { method: "POST", body: { scheduledAt: secondSlot.startUtc, durationMinutes: 60 } });
    check(`endpoint heredado también crea la visita canónica (${legacy.status} ${JSON.stringify(legacy.data)})`, legacy.status === 201 && Boolean(legacy.data.bookingId));
  }

  const overlap = await request("/api/visitas", { method: "POST", body: { propertyId, leadId, advisorUserId: advisorId, kind: "visita", scheduledAt: reservedStart, durationMinutes: 60 } });
  check("rechaza un hueco solapado", overlap.status === 409 && overlap.data.error.code === "slot_taken");
  const invalidTransition = await request(`/api/visitas/${visitId}/estado`, { method: "PATCH", body: { status: "completada" } });
  check("rechaza saltar el ciclo de visita", invalidTransition.status === 409 && invalidTransition.data.error.code === "invalid_transition");
  const directCancel = await request(`/api/bookings/${bookingId}`, { method: "PATCH", body: { action: "cancel" } });
  check("booking genérico no contradice la visita enlazada", directCancel.status === 409 && directCancel.data.error.code === "visit_linked");
  const approved = await request(`/api/visitas/${visitId}/estado`, { method: "PATCH", body: { status: "aprobada" } });
  check("aprueba la visita", approved.status === 200);

  const rescheduleTarget = availability.data.slots[3];
  check("hay un cuarto hueco para probar reprogramación", Boolean(rescheduleTarget?.startUtc));
  if (!rescheduleTarget) throw new Error("Se necesitan cuatro huecos para la prueba de reprogramación");
  const moved = await request(`/api/visitas/${visitId}/estado`, { method: "PATCH", body: { status: "reprogramada", scheduledAt: rescheduleTarget.startUtc } });
  check("reprograma usando el motor real de disponibilidad", moved.status === 200);
  const movedRows = await sql`SELECT v.scheduled_at AS visit_at, b.scheduled_at AS booking_at, v.status AS visit_status, b.status AS booking_status
    FROM visita_inmobiliaria v JOIN booking b ON b.id = v.booking_id WHERE v.id = ${visitId}`;
  check(`visita y reserva cambian de fecha atómicamente (${JSON.stringify({ esperado: rescheduleTarget.startUtc, real: movedRows[0] })})`, movedRows[0]?.visit_at.toISOString() === rescheduleTarget.startUtc && movedRows[0]?.booking_at.toISOString() === rescheduleTarget.startUtc && movedRows[0]?.visit_status === "reprogramada" && movedRows[0]?.booking_status === "agendada");
  const restoredPending = await request(`/api/visitas/${visitId}/estado`, { method: "PATCH", body: { status: "pendiente" } });
  check("la visita reprogramada vuelve a pendiente", restoredPending.status === 200);

  const cancelled = await request(`/api/visitas/${visitId}/estado`, { method: "PATCH", body: { status: "cancelada", reason: "Prueba E2E" } });
  check("cancela visita y booking", cancelled.status === 200);
  const afterCancel = await sql`SELECT b.status FROM booking b WHERE b.id = ${bookingId}`;
  check("cancelación libera el hueco", afterCancel[0]?.status === "cancelada");
  const recreated = await request("/api/visitas", { method: "POST", body: { propertyId, leadId, advisorUserId: advisorId, kind: "visita", scheduledAt: reservedStart, durationMinutes: 60 } });
  check("hueco cancelado puede reservarse de nuevo", recreated.status === 201);
  const list = await request("/api/visitas");
  check("listado incluye timezone y reserva canónica", list.status === 200 && list.data.visitas.some((v) => v.id === recreated.data.id && v.bookingId && v.timezone));
  const crossTenant = await request(`/api/visitas/${visitId}/estado`, { method: "PATCH", body: { status: "pendiente" }, cookie: foreignCookie });
  check("otro tenant no modifica la visita", crossTenant.status === 404);

  if (process.env.E2E_BROWSER === "1") {
    const { chromium } = await import("playwright");
    const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const browser = await chromium.launch({ headless: true, ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
    try {
      const context = await browser.newContext();
      context.setDefaultTimeout(30000);
      await context.addCookies(ownerCookie.split("; ").map((pair) => {
        const index = pair.indexOf("=");
        return { name: pair.slice(0, index), value: pair.slice(index + 1), url: base };
      }));
      const page = await context.newPage();
      await page.goto(`${base}/bookings`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Agendar visita" }).waitFor();
      await page.getByRole("tab", { name: "Diaria" }).click();
      const farDate = new Date(Date.now() + 30 * 86_400_000);
      while (farDate.getUTCDay() !== 0) farDate.setUTCDate(farDate.getUTCDate() + 1);
      const farDay = farDate.toISOString().slice(0, 10);
      await page.getByLabel("Seleccionar fecha").fill(farDay);
      await page.getByText("No quedan huecos libres para este día.").waitFor();
      check("UI no inventa horarios en un día cerrado", true);

      const browserSlot = availability.data.slots[2];
      check("hay un tercer hueco para probar la UI", Boolean(browserSlot));
      if (!browserSlot) throw new Error("Se necesitan tres huecos para la prueba de navegador");
      await page.getByLabel("Seleccionar fecha").fill(browserSlot.dayIso);
      await page.getByRole("button", { name: "Agendar visita" }).click();
      const dialog = page.getByRole("dialog", { name: "Agendar nueva visita" });
      await dialog.getByLabel("Propiedad", { exact: true }).selectOption(propertyId);
      await dialog.getByLabel("Prospecto", { exact: true }).selectOption(leadId);
      await dialog.getByLabel("Asesor", { exact: true }).selectOption(advisorId);
      await dialog.getByLabel("Horario disponible").selectOption(browserSlot.startUtc);
      const responsePromise = page.waitForResponse((response) => response.url().endsWith("/api/visitas") && response.request().method() === "POST");
      await dialog.getByRole("button", { name: "Guardar visita" }).click();
      const response = await responsePromise;
      const body = await response.json();
      check("UI agenda contra el hueco real y persiste", response.status() === 201 && Boolean(body.bookingId));
      await dialog.waitFor({ state: "hidden" });
      const uiRow = await sql`SELECT b.kind FROM visita_inmobiliaria v JOIN booking b ON b.id = v.booking_id WHERE v.id = ${body.id}`;
      check("la visita creada desde UI es canónica", uiRow[0]?.kind === "session");
      await context.close();
    } finally {
      await browser.close();
    }
  }

  console.log(`Visitas E2E: ${checks} comprobaciones correctas`);
} finally {
  if (owner?.organizationId) await sql`DELETE FROM organization WHERE id = ${owner.organizationId}`;
  if (foreign?.organizationId) await sql`DELETE FROM organization WHERE id = ${foreign.organizationId}`;
  await sql.end();
}

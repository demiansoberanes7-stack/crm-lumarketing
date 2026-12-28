/**
 * E2E de citas y tareas vencidas: aviso a los 15 minutos, ventana al entrar,
 * los cuatro resultados, archivadas, métricas, permisos y lo dejado para después.
 *
 * Requiere AGENDA, NOTIFICATIONS, FUNCIONES_NUEVAS=push, PUSH_TRUSTED_HOSTS=127.0.0.1
 * y DATABASE_URL para poner fechas pasadas. SHOTS=<carpeta> guarda capturas.
 */
import { createECDH, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL;
const SHOTS = process.env.SHOTS;
const local = (url) => ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-seguimiento solo corre contra localhost y una base local");
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const sql = postgres(DB, { max: 1, onnotice: () => undefined });

let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures += 1; console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(read, accept, timeout = 90_000) {
  const end = Date.now() + timeout;
  let value;
  do { value = await read(); if (accept(value)) return value; await wait(500); } while (Date.now() < end);
  return value;
}
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const email = (name) => `${name}-${run}@e2e.test`;
const TZ = "America/Tijuana";
const MIN = 60_000;
const DAY = 86_400_000;
const localDay = (ms = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(Date.now() + ms);

let pushes = 0;
const pushPort = Number(process.env.PUSH_MOCK_PORT ?? 4012);
const pushService = createServer((req, res) => { req.resume(); pushes += 1; res.writeHead(201).end(); });
await new Promise((resolve, reject) => pushService.once("error", reject).listen(pushPort, "127.0.0.1", resolve));

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const errors = [];
async function person(options = {}) {
  const context = await browser.newContext({ baseURL: BASE, locale: "es-MX", timezoneId: TZ, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, serviceWorkers: "block", ...options });
  context.setDefaultTimeout(25_000);
  context.setDefaultNavigationTimeout(90_000);
  context.on("page", (page) => page.on("pageerror", (error) => errors.push(error.message)));
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const api = async (...args) => {
    const res = await call(...args);
    if (res.status >= 400) throw new Error(`${args[1] ?? "GET"} ${args[0]}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  return { context, call, api };
}
const windowOf = (page) => page.locator("[data-follow-up]");
const pick = (page, result) => windowOf(page).locator(`[data-register-option=${result}]`).click();
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(700); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
/** Una pestaña nueva es entrar otra vez al CRM. */
const enter = async (who, path = "/") => { const page = await who.context.newPage(); await page.goto(path); return page; };

try {
  const owner = await person(PHONE);
  await owner.api("/api/auth/sign-up/email", "POST", { email: email("duena"), password: PASSWORD, name: "Dueña Seguimiento" });
  await owner.api("/api/auth/organization", "POST", { name: `Seguimiento ${run}` });
  await owner.api("/api/settings/team", "POST", { name: "Marta Asesora", email: email("marta"), password: PASSWORD, role: "member" });
  const marta = await person();
  await marta.api("/api/auth/sign-in/email", "POST", { email: email("marta"), password: PASSWORD });
  const other = await person();
  await other.api("/api/auth/sign-up/email", "POST", { email: email("otra"), password: PASSWORD, name: "Otra Dueña" });
  await other.api("/api/auth/organization", "POST", { name: `Ajena ${run}` });
  const [{ org, id: ownerId }] = await sql`select m.organization_id as org, m.user_id as id from member m join "user" u on u.id = m.user_id where u.email = ${email("duena")}`;
  const [{ id: martaId }] = await sql`select id from "user" where email = ${email("marta")}`;
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  await owner.api("/api/notifications/push", "POST", { endpoint: `http://127.0.0.1:${pushPort}/tel-${run}`, keys: { p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") } });
  // Abierto a toda hora: aquí no se prueba el horario del negocio.
  const allDay = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((key) => [key, [{ start: "00:00", end: "23:59" }]]));

  // Fechas en UTC sin zona, como las guarda el CRM.
  const utc = (ms) => new Date(Date.now() + ms).toISOString();
  const bookings = {};
  const cita = async (key, title, ms, more = {}) => {
    const id = `bk_${key}_${run}`; bookings[key] = id;
    await sql`insert into booking ${sql({ id, organization_id: org, user_id: ownerId, title, scheduled_at: utc(ms), duration_minutes: 30, activity_type: "capacitacion", connector: "enlace-fijo", ...more })}`;
    return id;
  };
  const tarea = async (body) => (await owner.api("/api/tareas", "POST", { assigneeId: ownerId, ...body }));

  // ── Aviso a los 15 minutos ──
  await until(() => sql`select id from alert_rule where organization_id = ${org} and event_type = 'booking.unresolved'`, (rows) => rows.length > 0);
  // Las reglas ya llevaban tiempo: la cita vieja queda fuera, la reciente no.
  await sql`update alert_rule set created_at = created_at - interval '30 minutes' where organization_id = ${org}`;
  await cita("vieja", "Cita vieja", -2 * DAY);
  await cita("aviso", "Capacitación Madi", -16 * MIN);
  await cita("pronto", "Apenas empezó", -12 * MIN);
  await cita("futura", "Cita futura", DAY);
  const alerts = () => sql`select title, body, href, subject_id from notification where organization_id = ${org} and subject_type in ('booking_follow_up', 'task_follow_up')`;
  await tarea({ title: "Llamar al notario", startAt: utc(-50 * MIN), endAt: utc(-20 * MIN) });
  const sent = await until(alerts, (rows) => rows.length >= 2);
  await wait(1_500);
  const mine = sent.find((row) => row.subject_id === bookings.aviso);
  check("a los 15 minutos avisa de la cita y de la tarea con horario", sent.length === 2 && mine && sent.some((row) => row.title.includes("Llamar al notario")), sent);
  check("no manda ráfaga por lo viejo ni avisa antes de los 15 minutos", !sent.some((row) => [bookings.vieja, bookings.pronto].includes(row.subject_id)), sent);
  check("el aviso abre la ventana en su cita", mine?.href === `/bookings?seguimiento=${bookings.aviso}` && mine.title.includes("¿Se hizo la cita?"), mine);
  await until(async () => pushes, (count) => count >= 2, 20_000);
  check("sale como notificación del teléfono", pushes >= 2, pushes);

  // ── Ventana al entrar ──
  await tarea({ title: "Enviar cotización", dueDate: `${localDay(-3 * DAY)}T12:00:00.000Z` });
  await tarea({ title: "Vence hoy", dueDate: `${localDay()}T12:00:00.000Z` });
  await cita("ajena", "Cita de Marta", -60 * MIN, { user_id: martaId });
  await cita("suelta", "Cita sin responsable", -90 * MIN, { user_id: null });
  const pending = async (who) => (await who.api("/api/seguimiento")).items.map((item) => item.title);
  check("la dueña ve lo suyo y lo que no tiene responsable, lo más reciente primero",
    (await pending(owner)).join() === "Capacitación Madi,Llamar al notario,Cita sin responsable,Cita vieja,Enviar cotización", await pending(owner));
  check("la asesora solo ve lo suyo", (await pending(marta)).join() === "Cita de Marta", await pending(marta));
  check("otra empresa no ve nada", (await pending(other)).length === 0);

  let page = await enter(owner);
  await windowOf(page).waitFor();
  check("al entrar sale la ventana con la más reciente", (await windowOf(page).innerText()).includes("Capacitación Madi") && (await windowOf(page).innerText()).includes("Faltan 5 por actualizar"), await windowOf(page).innerText());
  check("no se encima con los accesos rápidos", await page.locator("[data-quick-start]").count() === 0);
  await windowOf(page).evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
  const box = await windowOf(page).boundingBox();
  check("cabe completa en el celular", box.y >= 0 && box.y + box.height <= 844 && box.x >= 0 && box.x + box.width <= 390, box);
  await shot(page, "1-ventana-celular");
  await pick(page, "hecha");
  await page.getByRole("dialog").getByText("Llamar al notario").waitFor();
  const booking = async (key) => (await sql`select status, resolved_at, resolved_by, reschedule_count, rescheduled_at, scheduled_at from booking where id = ${bookings[key]}`)[0];
  let row = await booking("aviso");
  check("«Sí se hizo» guarda resultado, fecha y persona", row.status === "realizada" && row.resolved_at && row.resolved_by === ownerId, row);

  // Tarea con horario: se mueve completa.
  await pick(page, "reagendada");
  await windowOf(page).getByLabel("Fecha").fill(localDay(2 * DAY));
  await windowOf(page).getByLabel("Hora").fill("10:30");
  await shot(page, "2-reagendar-celular");
  await windowOf(page).getByRole("button", { name: "Guardar fecha" }).click();
  await page.getByRole("dialog").getByText("Cita sin responsable").waitFor();
  const task = async (title) => (await sql`select * from project_task where organization_id = ${org} and title = ${title}`)[0];
  let item = await task("Llamar al notario");
  check("reagendar una tarea conserva su duración y la deja activa", item.end_at - item.start_at === 30 * MIN && item.end_at > new Date() && !item.archived_at && item.reschedule_count === 1, item);

  await pick(page, "no_realizada");
  await page.getByRole("dialog").getByText("Cita vieja").waitFor();
  check("«No se realizó» queda guardado", (await booking("suelta")).status === "no_show");

  // Cita: el servidor revisa el horario y dice por qué no.
  await pick(page, "reagendada");
  await windowOf(page).getByLabel("Fecha").evaluate((input) => { input.removeAttribute("min"); });
  await windowOf(page).getByLabel("Fecha").fill(localDay(-DAY));
  await windowOf(page).getByRole("button", { name: "Guardar fecha" }).click();
  await windowOf(page).getByRole("alert").filter({ hasText: "ya pasó" }).waitFor();
  check("no deja reagendar al pasado", (await booking("vieja")).reschedule_count === 0);
  await owner.call("/api/calendar/settings", "PUT", { weeklyHours: allDay });
  await windowOf(page).getByLabel("Fecha").fill(localDay(3 * DAY));
  await windowOf(page).getByLabel("Hora").fill("11:00");
  await windowOf(page).getByRole("button", { name: "Guardar fecha" }).click();
  await page.getByRole("dialog").getByText("Enviar cotización").waitFor().catch(async () => console.log("   ", await windowOf(page).innerText()));
  row = await booking("vieja");
  check("la cita reagendada sigue agendada con su nueva fecha", row.status === "agendada" && row.reschedule_count === 1 && row.scheduled_at > new Date(), row);
  await pick(page, "concluida");
  await windowOf(page).waitFor({ state: "detached" });
  item = await task("Enviar cotización");
  check("la tarea concluida se archiva sin contarse como terminada", item.outcome === "concluida" && item.archived_at && item.estado !== "terminado" && item.resolved_by === ownerId, item);
  await page.locator("[data-quick-start]").waitFor();
  check("al acabar salen los accesos rápidos", true);
  check("ya no queda nada pendiente", (await pending(owner)).length === 0, await pending(owner));
  await page.close();

  // ── Archivadas y métricas ──
  const desk = await person();
  await desk.api("/api/auth/sign-in/email", "POST", { email: email("duena"), password: PASSWORD });
  page = await enter(desk, "/bookings");
  await page.getByRole("button", { name: "Citas archivadas" }).click();
  const archived = page.locator("[data-archived-bookings]");
  await archived.getByText("Capacitación Madi").waitFor();
  check("las citas con resultado están en Archivadas", (await archived.innerText()).includes("No se realizó") && (await archived.innerText()).includes("Realizada"), await archived.innerText());
  const month = (await desk.api(`/api/bookings?from=${localDay(-5 * DAY)}&to=${localDay(5 * DAY)}`)).bookings.map((entry) => entry.title);
  check("y ya no en el calendario; la reagendada sí", !month.includes("Capacitación Madi") && month.includes("Cita vieja"), month);
  await archived.scrollIntoViewIfNeeded();
  await shot(page, "3-archivadas");
  await archived.getByText("Capacitación Madi").click();
  await page.getByRole("button", { name: "Volver a abrir" }).click();
  await until(() => booking("aviso"), (value) => value.status === "agendada", 10_000);
  row = await booking("aviso");
  check("una equivocación se corrige: vuelve a abrirse", row.status === "agendada" && row.resolved_at === null, row);
  await desk.api(`/api/bookings/${bookings.aviso}`, "PATCH", { action: "status", status: "realizada" });

  await page.goto("/tareas");
  await page.locator("[data-task-group=archivadas]").getByText("Concluida", { exact: true }).waitFor();
  check("la tarea aparece archivada con su resultado", true);

  await page.goto("/dashboard");
  const table = page.locator("[data-follow-up-metrics]");
  await table.waitFor();
  const cells = async (key) => (await table.locator(`[data-row=${key}] td`).allInnerTexts()).join();
  const metrics = { hechas: await cells("hechas"), reagendadas: await cells("reagendadas"), concluidas: await cells("concluidas"), noRealizadas: await cells("noRealizadas"), sinActualizar: await cells("sinActualizar") };
  check("las métricas cuentan cada resultado de todo el equipo", JSON.stringify(metrics) === JSON.stringify({ hechas: "1,0", reagendadas: "1,1", concluidas: "0,1", noRealizadas: "1,0", sinActualizar: "1,0" }), metrics);
  await page.keyboard.press("Escape");
  await table.scrollIntoViewIfNeeded();
  await shot(page, "4-metricas");

  // ── Permisos y pantallas viejas ──
  const [martaItem] = (await marta.api("/api/seguimiento")).items;
  const answer = (who, id, data, kind = "cita") => who.call(`/api/seguimiento/${kind}/${id}`, "POST", data);
  check("otra empresa no puede cambiarla", (await answer(other, bookings.ajena, { result: "hecha", at: martaItem.at })).status === 404);
  check("la asesora no cambia una cita de la dueña", (await answer(marta, bookings.vieja, { result: "hecha", at: martaItem.at })).status === 404);
  check("una pantalla con fecha vieja no pisa el cambio", (await answer(marta, bookings.ajena, { result: "hecha", at: utc(0) })).status === 409);
  check("una cita que aún no llega no se responde aquí", (await answer(owner, bookings.futura, { result: "hecha", at: utc(DAY) })).status === 409);
  const twice = await Promise.all([1, 2].map(() => answer(marta, bookings.pronto, { result: "hecha", at: martaItem.at })));
  check("no responde por lo que no es suyo aunque insista", twice.every((res) => res.status === 404), twice);

  // ── Dejar para después, y volver por el aviso ──
  page = await enter(marta);
  await windowOf(page).waitFor();
  await windowOf(page).getByRole("button", { name: "Dejar para después" }).click();
  await windowOf(page).waitFor({ state: "detached" });
  await page.reload();
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(1_500);
  check("lo dejado para después no vuelve a salir en esa pestaña", await windowOf(page).count() === 0);
  await page.goto(`/bookings?seguimiento=${bookings.ajena}`);
  await windowOf(page).waitFor();
  check("al tocar el aviso sí se abre, con la dirección limpia", (await windowOf(page).innerText()).includes("Cita de Marta") && await until(async () => !page.url().includes("seguimiento"), Boolean, 5_000), page.url());
  await answer(owner, bookings.ajena, { result: "no_realizada", at: martaItem.at });
  await pick(page, "hecha");
  await windowOf(page).getByRole("alert").filter({ hasText: "Alguien ya la actualizó" }).waitFor();
  await windowOf(page).getByRole("button", { name: "Continuar" }).click();
  await windowOf(page).waitFor({ state: "detached" });
  check("si otra persona ya respondió, lo dice y no lo cambia", (await booking("ajena")).status === "no_show");
  page = await enter(marta);
  await page.locator("[data-quick-start]").waitFor();
  check("sin pendientes, el CRM abre como siempre", await windowOf(page).count() === 0);

  check("sin errores en pantalla", errors.length === 0, errors);
} catch (error) {
  failures += 1;
  console.error("FAIL", error);
} finally {
  await browser.close();
  await sql.end();
  pushService.close();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

/**
 * E2E de recordatorios: alta guiada, aviso en campana y celular, repetición,
 * «Hecho» sin saltarse la siguiente, pausa, permisos de asesor, otra empresa,
 * atrasados tras una caída, alarma con timbre y pantalla en computadora y teléfono.
 *
 * Requiere NOTIFICATIONS, FUNCIONES_NUEVAS=push y PUSH_TRUSTED_HOSTS=127.0.0.1.
 * Con APP_BASE_URL_2 (otro proceso sobre la misma base) comprueba que no se
 * repiten avisos. Necesita DATABASE_URL para adelantar el reloj.
 */
import { createECDH, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL;
const SHOTS = process.env.SHOTS;
const local = (url) => ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-recordatorios solo corre contra localhost y una base local");
const sql = postgres(DB, { max: 1, onnotice: () => undefined });

let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures += 1; console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(read, accept, timeout = 25_000) {
  const end = Date.now() + timeout;
  let value;
  do { value = await read(); if (accept(value)) return value; await wait(250); } while (Date.now() < end);
  return value;
}
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const email = (name) => `${name}-${run}@e2e.test`;

let pushes = 0;
const pushPort = Number(process.env.PUSH_MOCK_PORT ?? 4012);
// Solo cuentan los de este celular: las alarmas de una corrida anterior sobre la misma base siguen sonando unos minutos.
const pushService = createServer((req, res) => { req.resume(); if (req.url === `/tel-${run}`) pushes += 1; else console.log(`  · aviso de otra corrida: ${req.url}`); res.writeHead(201).end(); });
await new Promise((resolve, reject) => pushService.once("error", reject).listen(pushPort, "127.0.0.1", resolve));

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
async function person(options = {}) {
  const context = await browser.newContext({ baseURL: BASE, locale: "es-MX", viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, ...options });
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
const shown = (locator, timeout = 5_000) => locator.waitFor({ timeout }).then(() => true, () => false);
const day = (ms) => new Date(Date.now() + ms).toISOString().slice(0, 10);
const DAY = 86_400_000;
const daily = (title, more = {}) => ({ title, repeat: "days", every: 1, startsOn: day(-10 * DAY), atTime: "00:01", ...more });

try {
  // ── Dos empresas, una dueña y una asesora ──
  const owner = await person();
  await owner.api("/api/auth/sign-up/email", "POST", { email: email("duena"), password: PASSWORD, name: "Dueña Recordatorios" });
  await owner.api("/api/auth/organization", "POST", { name: `Recordatorios ${run}` });
  await owner.api("/api/settings/team", "POST", { name: "Marta Asesora", email: email("marta"), password: PASSWORD, role: "member" });
  const marta = await person({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await marta.api("/api/auth/sign-in/email", "POST", { email: email("marta"), password: PASSWORD });
  const other = await person();
  await other.api("/api/auth/sign-up/email", "POST", { email: email("otra"), password: PASSWORD, name: "Otra Dueña" });
  await other.api("/api/auth/organization", "POST", { name: `Ajena ${run}` });
  const [{ org, user: ownerId }] = await sql`select m.organization_id as org, m.user_id as "user" from member m join "user" u on u.id = m.user_id where u.email = ${email("duena")}`;
  const [{ user: martaId }] = await sql`select id as "user" from "user" where email = ${email("marta")}`;
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  await owner.api("/api/notifications/push", "POST", { endpoint: `http://127.0.0.1:${pushPort}/tel-${run}`, keys: { p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") } });

  const list = async (who, team = false) => (await who.api(`/api/recordatorios${team ? "?equipo=1" : ""}`)).reminders;
  const find = async (who, id) => (await list(who)).find((item) => item.id === id);
  const alerts = (id) => sql`select title, body, delivered_at from notification where organization_id = ${org} and subject_id = ${id}`;
  /** Adelanta el reloj: la siguiente vez ya tocó. */
  const dueNow = (id, ago = "1 second") => sql`update reminder set next_at = (now() at time zone 'UTC') - ${ago}::interval where id = ${id}`;
  const settle = async () => { await until(async () => (await sql`select count(*)::int as n from app_event where status = 'pending' and run_at <= (now() at time zone 'UTC')`)[0].n, (n) => n === 0); await wait(1_000); };

  // ── Alta guiada en computadora ──
  /** Cuenta los golpes del timbre: sin bocinas es lo que se puede comprobar. */
  const countStrikes = (context) => context.addInitScript(() => {
    window.__strikes = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) { window.__strikes += 1; return start.apply(this, args); };
  });
  const strikes = (target) => target.evaluate(() => window.__strikes);
  await countStrikes(owner.context); await countStrikes(marta.context);
  const page = await owner.context.newPage();
  const alarm = page.locator("[data-reminder-alarm]");
  await page.goto("/recordatorios");
  await page.getByText("No hay recordatorios").waitFor();
  await page.getByRole("button", { name: "Agregar recordatorio" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  check("no avanza sin decir qué recordar", await shown(dialog.getByRole("alert").filter({ hasText: "Escribe qué quieres recordar" })));
  await dialog.getByLabel("Recordatorio", { exact: true }).fill("Revisar mensajes sin contestar");
  await dialog.getByLabel("Notas (opcional)").fill("Empezar por los de Messenger");
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await dialog.getByLabel("Fecha").fill("2024-01-10");
  await dialog.getByRole("button", { name: "Guardar recordatorio" }).click();
  check("no acepta una hora que ya pasó", await shown(dialog.getByRole("alert").filter({ hasText: "ya pasaron" })), await dialog.innerText());
  await dialog.getByLabel("Se repite").selectOption("hours");
  await dialog.getByLabel("Cada cuántas horas").fill("2");
  const preview = await dialog.locator("[data-reminder-preview]").innerText();
  check("enseña el plan en palabras antes de guardar", preview.includes("Cada 2 horas, de 09:00 a 18:00") && preview.includes("Próximo aviso"), preview);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/agregar.png` });
  await dialog.getByRole("button", { name: "Guardar recordatorio" }).click();
  await page.locator("[data-reminder]").getByText("Revisar mensajes sin contestar").waitFor();
  const [hourly] = await list(owner);
  check("queda guardado para quien lo crea", hourly.assignedUserId === ownerId && hourly.repeat === "hours" && hourly.every === 2 && hourly.untilTime === "18:00", hourly);

  // ── Llega a la campana y al celular, y sigue repitiéndose ──
  await dueNow(hourly.id);
  await until(() => alerts(hourly.id), (rows) => rows[0]?.delivered_at);
  await settle();
  const first = await alerts(hourly.id);
  check("avisa una sola vez en la campana", first.length === 1 && first[0].title === "Recordatorio: Revisar mensajes sin contestar" && first[0].body.includes("Messenger"), first);
  check("avisa al celular", (await until(async () => pushes, (n) => n > 0)) === 1, pushes);
  // Si lo entregó el otro proceso, la pantalla lo ve en su revisión de cada minuto.
  check("la pantalla se actualiza sola", await shown(page.locator("[data-reminder]").getByText(/Era para el/), process.env.APP_BASE_URL_2 ? 65_000 : 8_000));

  // ── Suena como alarma con el CRM abierto y se repite en el celular ──
  check("con el CRM abierto sale la alarma", await shown(alarm.getByText("Revisar mensajes sin contestar"), process.env.APP_BASE_URL_2 ? 65_000 : 8_000));
  const heard = await strikes(page); await wait(2_500);
  check("el timbre suena y sigue sonando", heard > 0 && (await strikes(page)) > heard, heard);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/alarma.png` });
  const older = (minutes) => sql`update notification_delivery v set sent_at = (now() at time zone 'UTC') - make_interval(mins => ${minutes}) from notification n where n.id = v.notification_id and n.subject_id = ${hourly.id} and v.channel = 'push' and v.status = 'SENT'`;
  const waitTick = () => wait(12_000);
  await waitTick();
  check("no insiste antes de tiempo", pushes === 1, pushes);
  await older(4);
  check("sin atender, vuelve a sonar en el celular", (await until(async () => pushes, (n) => n > 1)) === 2, pushes);
  check("la campana sigue con un solo aviso", (await alerts(hourly.id)).length === 1);
  await sql`update notification set occurrences = 5 where subject_id = ${hourly.id}`;
  await older(4); await waitTick();
  check("deja de insistir al llegar al tope", pushes === 2, pushes);
  await sql`update notification set occurrences = 1 where subject_id = ${hourly.id}`;
  await alarm.getByRole("button", { name: "En 10 minutos" }).click();
  await alarm.waitFor({ state: "detached" });
  const quiet = await strikes(page); await older(4); await waitTick();
  check("posponer calla el timbre y el celular", (await strikes(page)) === quiet && pushes === 2 && (await find(owner, hourly.id)).waiting, pushes);
  const snoozed = await sql`update app_event set run_at = (now() at time zone 'UTC') where subject_id = ${hourly.id} and status = 'pending' returning extract(epoch from run_at - created_at) as elapsed`;
  check("deja listo un solo aviso para después", snoozed.length === 1, snoozed);
  check("al cumplirse vuelve a sonar en los dos", await shown(alarm, 65_000) && (await until(async () => pushes, (n) => n > 2)) === 3, pushes);
  await alarm.getByRole("button", { name: "Detener alarma" }).click();
  await older(4); await waitTick();
  check("detenerla también calla al celular y no lo da por hecho", pushes === 3 && (await alarm.count()) === 0 && (await find(owner, hourly.id)).waiting, pushes);
  let now = await find(owner, hourly.id);
  const [{ next_at: next }] = await sql`select next_at from reminder where id = ${hourly.id}`;
  check("ya tiene programada la siguiente vez", now.waiting && next > new Date(), { now, next });

  // ── «Hecho»: un doble toque no se lleva la siguiente ──
  const twice = await Promise.all([1, 2].map(() => owner.api(`/api/recordatorios/${hourly.id}/estado`, "POST", { action: "hecho", at: now.at })));
  check("marcar dos veces cuenta una", twice.filter((item) => item.changed).length === 1, twice);
  now = await find(owner, hourly.id);
  check("vuelve a esperar su siguiente hora", !now.waiting && now.at === next.toISOString() && now.doneToday, now);

  // ── Pausar y reanudar ──
  await owner.api(`/api/recordatorios/${hourly.id}/estado`, "POST", { action: "pausar" });
  check("en pausa no tiene próximo aviso", (await sql`select next_at from reminder where id = ${hourly.id}`)[0].next_at === null && (await find(owner, hourly.id)).group === "pausados");
  await owner.api(`/api/recordatorios/${hourly.id}/estado`, "POST", { action: "reanudar" });
  check("al reanudar calcula el siguiente", new Date((await find(owner, hourly.id)).at) > new Date());

  /** Si el recorrido cruza una hora del plan, ese aviso real se metería en las cuentas. */
  const park = () => sql`update reminder set next_at = (now() at time zone 'UTC') + interval '1 day' where id = ${hourly.id}`;
  await park();

  // ── Una sola vez ──
  const once = (await owner.api("/api/recordatorios", "POST", { title: "Renovar el dominio", repeat: "once", startsOn: day(3 * DAY), atTime: "10:00" })).id;
  // La fecha también se mueve al pasado: el plan manda, no solo `next_at`.
  await sql`update reminder set starts_on = ${day(-DAY)} where id = ${once}`;
  await dueNow(once);
  await until(() => alerts(once), (rows) => rows[0]?.delivered_at);
  await owner.api(`/api/recordatorios/${once}/estado`, "POST", { action: "hecho", at: (await find(owner, once)).at });
  check("uno de una sola vez termina en «Hechos»", (await find(owner, once)).group === "hechos");
  check("cambiar la zona horaria mueve la hora, no la regla", await (async () => {
    const id = (await owner.api("/api/recordatorios", "POST", { title: "Cerrar el mes", repeat: "months", startsOn: "2026-01-31", atTime: "09:00" })).id;
    const before = (await find(owner, id)).at;
    const { settings } = await owner.api("/api/settings/business");
    await owner.api("/api/settings/business", "PUT", { ...settings, timezone: "America/Mexico_City" });
    const moved = (await find(owner, id)).at;
    await owner.api("/api/settings/business", "PUT", settings);
    return new Date(before) - new Date(moved) === 2 * 3_600_000 && (await find(owner, id)).at === before;
  })());

  // ── Permisos ──
  check("sin sesión no entra", (await fetch(`${BASE}/api/recordatorios`)).status === 401);
  const forMarta = (await owner.api("/api/recordatorios", "POST", daily("Confirmar visitas del día", { assignedUserId: martaId }))).id;
  check("la asesora ve el suyo y no los de otros", (await list(marta, true)).map((item) => item.id).join() === forMarta);
  check("la asesora no toca los ajenos", (await marta.call(`/api/recordatorios/${hourly.id}`, "DELETE")).status === 404 && (await marta.call(`/api/recordatorios/${hourly.id}/estado`, "POST", { action: "pausar" })).status === 404);
  check("la asesora no crea para otra persona", (await marta.call("/api/recordatorios", "POST", daily("Ajeno", { assignedUserId: ownerId }))).status === 422);
  check("otra empresa no los alcanza", (await list(other, true)).length === 0 && (await other.call(`/api/recordatorios/${hourly.id}`, "PATCH", daily("x"))).status === 404);
  check("rechaza a alguien fuera del equipo", (await owner.call("/api/recordatorios", "POST", daily("x", { assignedUserId: "nadie" }))).status === 422);
  check("rechaza datos sin sentido", (await owner.call("/api/recordatorios", "POST", daily("x", { every: 0 }))).status === 422 && (await owner.call("/api/recordatorios", "POST", daily("x", { startsOn: "2026-02-31" }))).status === 422);

  // ── Varios a la vez, con uno o dos procesos ──
  const many = [];
  for (let i = 0; i < 12; i++) many.push((await owner.api("/api/recordatorios", "POST", { title: `Puntual ${i}`, repeat: "once", startsOn: day(5 * DAY), atTime: "08:00" })).id);
  await sql`update reminder set next_at = (now() at time zone 'UTC') where id in ${sql(many)}`;
  await until(async () => (await sql`select 1 from notification where subject_id in ${sql(many)}`).length, (n) => n >= 12);
  await settle(); await wait(11_000);
  check(`doce a la vez avisan una vez cada uno${process.env.APP_BASE_URL_2 ? " con dos procesos" : ""}`, (await sql`select subject_id from notification where subject_id in ${sql(many)}`).length === 12);
  await sql`delete from reminder where id in ${sql(many)}`;

  // ── Tras una caída: un solo aviso con el total ──
  const late = [];
  for (const title of ["Pagar el predial", "Renovar el seguro de la oficina", "Pedir avalúo", "Revisar anuncios", "Firmar exclusiva", "Mandar recibos"]) late.push((await owner.api("/api/recordatorios", "POST", { title, repeat: "once", startsOn: day(5 * DAY), atTime: "08:00" })).id);
  await sql`update reminder set starts_on = ${day(-2 * DAY)}, next_at = (now() at time zone 'UTC') - interval '2 days' where id in ${sql(late)}`;
  await until(() => alerts(ownerId), (rows) => rows.length > 0);
  await settle();
  const summary = await alerts(ownerId);
  check("seis atrasados llegan en un solo aviso", summary.length === 1 && /tienes 6 por atender/.test(summary[0].title) && (await sql`select 1 from notification where subject_id in ${sql(late)}`).length === 0, summary);
  check("los seis quedan como vencidos", (await list(owner)).filter((item) => late.includes(item.id) && item.group === "vencidas").length === 6);
  await sql`delete from reminder where id in ${sql(late.slice(2))}`;

  // ── De noche, el aviso nuevo sustituye al que no ha salido ──
  const weekday = new Date().getUTCDay();
  await owner.api("/api/notifications/preferences", "PUT", { minPriority: "informativa", mutedModules: [], schedule: { days: [(weekday + 3) % 7], from: "03:00", to: "03:05" } });
  // Es la misma hora del plan una y otra vez: se libera la clave que impide repetirla.
  for (let i = 1; i <= 2; i++) { await sql`update app_event set dedupe_key = dedupe_key || ${`-${i}`} where subject_id = ${hourly.id}`; await dueNow(hourly.id, `${i} seconds`); await until(async () => (await sql`select 1 from reminder where id = ${hourly.id} and next_at > (now() at time zone 'UTC')`).length, (n) => n > 0); await settle(); }
  await park();
  const held = await sql`select v.status from notification_delivery v join notification n on n.id = v.notification_id where n.subject_id = ${hourly.id} and v.channel = 'crm' and n.delivered_at is null`;
  check("en horario de silencio no se acumulan", held.filter((row) => row.status === "PENDING").length === 1 && held.some((row) => row.status === "CANCELLED"), held);

  // ── Pantalla en computadora ──
  await page.goto("/recordatorios");
  await page.locator('[data-reminder-group="vencidas"]').waitFor();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/recordatorios.png` });
  await page.locator('[data-reminder-filter="vencidas"]').click();
  check("el filtro deja solo las vencidas", (await page.locator("[data-reminder-group]").count()) === 1);
  await page.locator('[data-reminder-filter="todos"]').click();
  await page.getByLabel("Ver los de todo el equipo").check();
  await page.getByText("Para Marta Asesora").waitFor();
  check("administración puede ver los del equipo", true);
  await page.getByRole("button", { name: "Editar Cerrar el mes" }).click();
  await dialog.getByLabel("Recordatorio", { exact: true }).fill("Cerrar el mes y mandar reporte");
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await dialog.getByRole("button", { name: "Guardar recordatorio" }).click();
  await page.getByText("Cerrar el mes y mandar reporte").waitFor();
  check("se edita tocando el renglón", true);
  await page.getByRole("button", { name: "Eliminar Pagar el predial" }).click();
  await page.locator("[data-confirm-accept]").click();
  await until(() => list(owner), (items) => !items.some((item) => item.id === late[0]));
  check("se elimina con confirmación", !(await find(owner, late[0])));

  // ── Teléfono ──
  await marta.api("/api/recordatorios", "POST", { title: "Llamar a los prospectos de la semana", repeat: "weeks", startsOn: day(-4 * DAY), atTime: "11:30", notes: "Los que pidieron ver casas en Otay" });
  await dueNow(forMarta);
  const phone = await marta.context.newPage();
  await phone.goto("/recordatorios");
  // Sin un toque el navegador no deja sonar: la persona ya venía usando el CRM.
  await phone.locator("[data-reminder]").first().waitFor();
  await phone.locator("h1").first().tap();
  check("avisa que su celular no está activado", await shown(phone.locator('[data-alarm-status="sin-celular"]').getByRole("link", { name: "Activar en mi celular" })));
  const ringing = phone.locator("[data-reminder-alarm]");
  check("la alarma sale también en su teléfono", await shown(ringing.getByText("Confirmar visitas del día"), 65_000));
  check("los botones de la alarma se tocan con el pulgar", (await ringing.locator("button").evaluateAll((items) => items.length === 3 && items.every((item) => item.getBoundingClientRect().height >= 44))));
  if (SHOTS) { await wait(600); await phone.screenshot({ path: `${SHOTS}/celular-alarma.png` }); }
  check("la alarma de la asesora no suena a la dueña", (await owner.api("/api/recordatorios/sonando")).reminders.length === 0);
  await ringing.getByRole("button", { name: "Detener alarma" }).tap();
  await ringing.waitFor({ state: "detached" });
  await phone.locator("[data-reminder]").first().waitFor();
  await phone.getByText(/Era para el/).waitFor({ timeout: 15_000 });
  const fits = () => phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  check("cabe en el teléfono", await fits());
  check("sus botones se tocan con el pulgar", (await phone.locator("[data-reminder] button, [data-reminder-filter]").evaluateAll((items) => items.every((item) => item.getBoundingClientRect().height >= 44))));
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/celular.png` });
  await phone.locator(`[data-reminder="${forMarta}"]`).getByRole("button", { name: "Hecho" }).tap();
  await until(() => find(marta, forMarta), (item) => item.doneToday);
  check("«Hecho» funciona con un toque y mueve el avance", (await phone.locator("[data-reminder-progress]").getByText("Terminaste lo de hoy").waitFor().then(() => true, () => false)));
  await phone.getByRole("button", { name: "Agregar recordatorio" }).tap();
  const sheet = phone.getByRole("dialog");
  check("a una asesora no le pregunta a quién avisar", (await sheet.getByLabel("Avisar a").count()) === 0);
  await sheet.getByLabel("Recordatorio", { exact: true }).fill("Tomar fotos de la casa");
  await sheet.getByRole("button", { name: "Siguiente" }).tap();
  await sheet.getByRole("button", { name: "Por meses" }).tap();
  await sheet.getByLabel("Empieza el").fill("2026-12-31");
  await sheet.getByText("Cada mes, el día 31 o el último del mes").waitFor();
  check("el formulario cabe en el teléfono", await fits());
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/celular-agregar.png` });
} catch (error) {
  failures += 1;
  console.log("FAIL el recorrido se detuvo:", error instanceof Error ? error.message : error);
} finally {
  await browser.close();
  await sql.end();
  pushService.close();
}
console.log(failures === 0 ? "\nTodo bien" : `\n${failures} fallos`);
process.exit(failures === 0 ? 0 : 1);

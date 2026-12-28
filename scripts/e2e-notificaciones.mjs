/**
 * E2E del centro de notificaciones (specs/025): dos empresas, cuatro roles,
 * avisos sin duplicar, espera, horario, pérdida de acceso, reintentos, avisos
 * de plataforma y la campana en escritorio, teléfono y teclado.
 *
 * La app corre en localhost con NOTIFICATIONS=on, ALLOW_SIGNUP=true y AGENDA=on.
 * Necesita DATABASE_URL para adelantar el reloj. Con APP_BASE_URL_2 (otro
 * proceso sobre la misma base) comprueba además que dos procesos no repiten.
 * Correr sobre una base limpia: la primera empresa es la principal.
 */
import postgres from "postgres";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const BASE_2 = process.env.APP_BASE_URL_2 ?? BASE;
const SHOTS = process.env.SHOTS;
for (const url of [BASE, BASE_2]) {
  if (!["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname)) throw new Error("e2e-notificaciones solo puede ejecutarse contra localhost");
}
const db = postgres(process.env.DATABASE_URL, { max: 1 });

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(read, accept, timeout = 25_000) {
  const end = Date.now() + timeout;
  let value;
  do { value = await read(); if (accept(value)) return value; await wait(300); } while (Date.now() < end);
  return value;
}
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const emailOf = (name) => `${name}-${run}@e2e.test`;

function session() {
  const jar = new Map();
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const call = async (path, method = "GET", data, base = BASE) => {
    const res = await fetch(base + path, {
      method, headers: { origin: BASE, "content-type": "application/json", cookie: cookie() },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    for (const item of res.headers.getSetCookie()) {
      const [pair] = item.split(";");
      jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* sin cuerpo */ }
    return { status: res.status, text, json };
  };
  call.live = async () => {
    const abort = new AbortController();
    const res = await fetch(`${BASE}/api/events`, { headers: { cookie: cookie() }, signal: abort.signal });
    const live = { text: "", close: () => abort.abort() };
    void (async () => {
      const decoder = new TextDecoder();
      for await (const chunk of res.body) live.text += decoder.decode(chunk, { stream: true });
    })().catch(() => undefined);
    return live;
  };
  return call;
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${res.text.slice(0, 300)}`);
  return res.json;
};
const inbox = async (who, query = "") => must("avisos", await who(`/api/notifications?limit=100${query}`)).notifications;
const titled = (list, text) => list.filter((item) => item.title.includes(text));
const waitFor = (who, text) => until(() => inbox(who), (list) => titled(list, text).length > 0).then((list) => titled(list, text));
/** Deja que el motor atienda todo lo pendiente antes de afirmar que algo NO llegó. */
const settle = () => until(async () => (await db`select count(*)::int as n from app_event where status = 'pending' and run_at <= now()`)[0].n, (n) => n === 0).then(() => wait(1500));

async function company(name, first) {
  const owner = session();
  must("alta", await owner("/api/auth/sign-up/email", "POST", { email: emailOf(first), password: PASSWORD, name: `Dueña ${name}` }));
  must("negocio", await owner("/api/auth/organization", "POST", { name: `${name} ${run}` }));
  return owner;
}

let browser;
try {
  // ── Dos empresas y cuatro roles ──
  const owner = await company("Alfa", "duena");
  for (const [name, role] of [["admin", "admin"], ["maria", "member"], ["pedro", "member"]]) {
    must(name, await owner("/api/settings/team", "POST", { name, email: emailOf(name), password: PASSWORD, role }));
  }
  const { members } = must("miembros", await owner("/api/members"));
  const id = (name) => members.find((member) => member.email === emailOf(name)).userId;
  const signIn = async (name) => {
    const who = session();
    must(name, await who("/api/auth/sign-in/email", "POST", { email: emailOf(name), password: PASSWORD }));
    return who;
  };
  const [admin, maria, pedro] = await Promise.all(["admin", "maria", "pedro"].map(signIn));
  const other = await company("Beta", "otra");
  const [{ organization_id: org }] = await db`select organization_id from member where user_id = ${id("maria")}`;

  check("la app tiene el módulo encendido", (await maria("/api/notifications")).status === 200);
  check("sin sesión no hay avisos", (await session()("/api/notifications")).status === 401);
  check("empieza sin avisos", (await inbox(maria)).length === 0);

  // ── Un aviso llega a quien le toca, en vivo y una vez ──
  const liveMaria = await maria.live();
  const liveOwner = await owner.live();
  const phone = (n) => `664${String(Date.now()).slice(-6)}${n}`;
  const contact = async (name, assigned, n, base) => must(name, await owner("/api/contacts", "POST", { name, phone: phone(n), ...(assigned ? { assignedUserId: id(assigned) } : {}) }, base)).contact.id;
  const ana = await contact("Ana Cliente", "maria", 1);
  let mine = await waitFor(maria, "Te asignaron a: Ana Cliente");
  check("asignar un contacto avisa a su asesor", mine.length === 1 && mine[0].href === `/contacts?contact=${ana}`, mine);
  await settle();
  check("el aviso llega en vivo a su dueña", liveMaria.text.includes("notification.new"), liveMaria.text);
  check("la campana de otra persona no se entera", !liveOwner.text.includes("notification.new"), liveOwner.text);
  liveMaria.close(); liveOwner.close();
  check("otro asesor no lo recibe", titled(await inbox(pedro), "Ana Cliente").length === 0);
  check("otra empresa no lo recibe", (await inbox(other)).length === 0);
  check("quien asignó no se avisa a sí misma", titled(await inbox(owner), "Te asignaron").length === 0);

  // ── Tareas, leído y no leído, filtros ──
  const task = must("tarea", await owner("/api/tareas", "POST", { title: `Llamar ${run}`, assigneeId: id("maria") }));
  await waitFor(maria, `Llamar ${run}`);
  must("editar", await owner(`/api/tareas/${task.taskId}`, "PATCH", { description: "sin cambiar de persona" }));
  await settle();
  check("editar una tarea sin cambiar de persona no vuelve a avisar", titled(await inbox(maria), `Llamar ${run}`).length === 1);
  let unread = must("contador", await maria("/api/notifications?count=1")).unread;
  check("el contador cuenta lo pendiente", unread >= 2, unread);
  const [first] = await inbox(maria);
  let res = await pedro("/api/notifications/read", "POST", { ids: [first.id], read: true });
  check("nadie marca los avisos de otra persona", res.json?.updated === 0, res.json);
  res = await maria("/api/notifications/read", "POST", { ids: [first.id], read: true });
  check("marcar uno como leído baja el contador", res.json?.updated === 1 && res.json.unread === unread - 1, res.json);
  await maria("/api/notifications/read", "POST", { ids: [first.id], read: false });
  check("los filtros separan módulo y búsqueda", (await inbox(maria, "&module=tareas")).every((item) => item.module === "tareas") && (await inbox(maria, "&q=100%25")).length === 0);

  // ── Dos procesos a la vez ──
  await Promise.all(Array.from({ length: 8 }, (_, n) => contact(`Doble ${n}`, "pedro", n + 2, n % 2 ? BASE_2 : BASE)));
  await until(() => inbox(pedro), (list) => titled(list, "Te asignaron a: Doble").length >= 8);
  await settle();
  const doubles = titled(await inbox(pedro), "Te asignaron a: Doble");
  check(`${BASE_2 === BASE ? "un proceso" : "dos procesos"} no pierden ni repiten avisos`, doubles.length === 8 && new Set(doubles.map((item) => item.title)).size === 8, doubles.map((item) => item.title));

  // ── Cliente sin respuesta (se adelanta el reloj en la base) ──
  const conversation = `cv_${run}`;
  await db`insert into conversation (id, organization_id, contact_id, last_inbound_at, last_message_at) values (${conversation}, ${org}, ${ana}, now() - interval '20 minutes', now())`;
  const message = (key, direction, minutes, text = "SECRETO DEL CLIENTE") => db`insert into message (id, organization_id, conversation_id, direction, text, status, created_at)
    values (${`msg_${run}_${key}`}, ${org}, ${conversation}, ${direction}, ${text}, 'sent', now() - make_interval(mins => ${minutes}))`;
  await message("a", "in", 20);
  console.log("     … esperando la revisión de cada minuto");
  mine = await until(() => inbox(maria), (list) => titled(list, "Espera respuesta").length > 0, 75_000).then((list) => titled(list, "Espera respuesta"));
  check("un cliente sin respuesta avisa a su asesor", mine.length === 1 && mine[0].priority === "alta", mine);
  check("el aviso no copia el mensaje del cliente", !JSON.stringify(await inbox(maria)).includes("SECRETO") && !JSON.stringify(await db`select * from app_event where organization_id = ${org}`).includes("SECRETO"));

  // ── Reglas ──
  check("un asesor no administra reglas", (await maria("/api/settings/notifications/rules")).status === 403);
  const overview = must("reglas", await admin("/api/settings/notifications/rules"));
  check("un administrador ve las reglas de su empresa, no las de la plataforma", overview.rules.length > 10 && overview.rules.every((rule) => rule.scope === "empresa") && !overview.scopes.includes("plataforma"), overview.scopes);
  const recipients = (value) => ({ responsible: false, admins: false, groupIds: [], userIds: [], ...value });
  const ventas = overview.groups.find((group) => group.name === "Ventas");
  must("grupo", await admin(`/api/settings/notifications/groups/${ventas.id}`, "PUT", { name: "Ventas", userIds: [id("maria"), id("pedro")] }));
  const rule = { name: "Prospecto muy valioso", eventType: "lead.amount_changed", priority: "critica", conditions: [{ field: "to", operator: "gte", value: 100_000_000 }], recipients: recipients({ groupIds: [ventas.id] }), cooldownMinutes: 60 };
  res = await admin("/api/settings/notifications/rules/preview", "POST", rule);
  check("la vista previa explica la regla", res.json?.summary?.includes("$1,000,000.00") && res.json.recipients.length === 2, res.json);
  const ruleId = must("crear regla", await admin("/api/settings/notifications/rules", "POST", rule)).id;
  res = await admin("/api/settings/notifications/rules", "POST", { ...rule, recipients: recipients({ userIds: ["usuario-de-otra-empresa"] }) });
  check("una regla no acepta personas de fuera", res.status === 422, res.text);
  res = await admin("/api/settings/notifications/rules", "POST", { ...rule, eventType: "system.error", conditions: [] });
  check("un administrador no crea reglas de la plataforma", res.status === 403, res.text);
  check("otra empresa no toca esta regla", (await other(`/api/settings/notifications/rules/${ruleId}`, "DELETE")).status === 404);
  check("otra empresa no ve la regla", !(await other("/api/settings/notifications/rules")).text.includes("Prospecto muy valioso"));
  check("otra empresa no toca el grupo", (await other(`/api/settings/notifications/groups/${ventas.id}`, "PUT", { name: "Ajeno", userIds: [] })).status === 404);
  check("un grupo repetido se rechaza", (await admin("/api/settings/notifications/groups", "POST", { name: "Ventas", userIds: [] })).status === 409);
  const { id: extra } = must("grupo nuevo", await admin("/api/settings/notifications/groups", "POST", { name: "Guardia", userIds: [] }));
  check("un grupo sin uso se borra", (await admin(`/api/settings/notifications/groups/${extra}`, "DELETE")).status === 200);

  const [{ id: lead }] = await db`select id from lead where contact_id = ${ana}`;
  const setAmount = (amountCents) => owner(`/api/pipeline/leads/${lead}`, "PATCH", { amountCents });
  must("monto bajo", await setAmount(5_000_000));
  must("monto alto", await setAmount(150_000_000));
  await waitFor(maria, "Cambió el monto: Ana Cliente");
  must("monto alto otra vez", await setAmount(160_000_000));
  await settle();
  mine = titled(await inbox(maria), "Cambió el monto: Ana Cliente");
  check("la condición filtra y la espera agrupa la repetición", mine.length === 1 && mine[0].occurrences === 2, mine);
  check("estar en el grupo no enseña clientes ajenos", titled(await inbox(pedro), "Ana Cliente").length === 0);

  // ── Preferencias, horario y pérdida de acceso ──
  const day = Number(new Date().getUTCDay());
  const later = { minPriority: "informativa", mutedModules: ["tareas"], schedule: { days: [(day + 3) % 7], from: "03:00", to: "03:05" } };
  must("preferencias", await maria("/api/notifications/preferences", "PUT", later));
  must("tarea silenciada", await owner("/api/tareas", "POST", { title: `Silenciada ${run}`, assigneeId: id("maria") }));
  const luis = await contact("Luis Diferido", "maria", "x".length);
  await settle();
  const held = async () => db`select d.id, d.status, d.last_error from notification_delivery d join notification n on n.id = d.notification_id where n.user_id = ${id("maria")} and n.subject_id = ${luis}`;
  check("un módulo silenciado no avisa", !JSON.stringify(await db`select title from notification where user_id = ${id("maria")}`).includes("Silenciada"));
  check("fuera de su horario el aviso espera", (await held()).every((row) => row.status === "PENDING") && (await held()).length > 0 && titled(await inbox(maria), "Luis Diferido").length === 0, await held());
  must("lo crítico pasa", await db`update alert_rule_state set last_notified_at = null where rule_id = ${ruleId}` && await setAmount(170_000_000));
  mine = await until(() => inbox(maria), (list) => titled(list, "Cambió el monto").length === 2).then((list) => titled(list, "Cambió el monto"));
  check("lo crítico llega aunque esté fuera de horario", mine.length === 2, mine);
  must("reasignar", await owner(`/api/contacts/${luis}`, "PATCH", { assignedUserId: id("pedro") }));
  await db`update notification_delivery set next_attempt_at = now() where status = 'PENDING'`;
  const cancelled = await until(held, (rows) => rows.every((row) => row.status === "CANCELLED"));
  check("si pierde el acceso antes de la entrega, se cancela", cancelled.every((row) => row.status === "CANCELLED") && titled(await inbox(maria), "Luis Diferido").length === 0, cancelled);
  must("preferencias normales", await maria("/api/notifications/preferences", "PUT", { minPriority: "informativa", mutedModules: [], schedule: null }));
  must("reasignar Ana", await owner(`/api/contacts/${ana}`, "PATCH", { assignedUserId: id("pedro") }));
  check("un contacto reasignado desaparece de los avisos de su asesor anterior", titled(await inbox(maria), "Ana Cliente").length === 0);
  must("devolver Ana", await owner(`/api/contacts/${ana}`, "PATCH", { assignedUserId: id("maria") }));

  // ── Reintentos e historial ──
  const [sample] = await db`select id from notification where user_id = ${id("maria")} limit 1`;
  await db`insert into notification_delivery (id, organization_id, notification_id, channel, attempts) values (${`ntd_${run}`}, ${org}, ${sample.id}, 'roto', 4)`;
  const broken = await until(() => db`select status, attempts from notification_delivery where id = ${`ntd_${run}`}`, ([row]) => row.status === "FAILED");
  check("una entrega que agota sus intentos queda como fallida, no se pierde", broken[0].status === "FAILED" && broken[0].attempts === 5, broken);
  check("el historial la muestra a administración", (await admin("/api/settings/notifications/history?status=FAILED")).json?.deliveries.some((item) => item.id === `ntd_${run}`));
  check("otra empresa no ve el historial", (await other("/api/settings/notifications/history")).json?.deliveries.length === 0);
  check("otra empresa no reintenta", (await other(`/api/settings/notifications/history/ntd_${run}/retry`, "POST")).status === 404);
  check("se puede reintentar a mano", (await admin(`/api/settings/notifications/history/ntd_${run}/retry`, "POST")).status === 200);
  await db`delete from notification_delivery where id = ${`ntd_${run}`}`;

  // ── Plataforma ──
  const [primary] = await db`select o.id from organization o join member m on m.organization_id = o.id and m.role = 'owner' order by o.created_at, o.id limit 1`;
  for (const n of [1, 2, 3]) {
    await db`insert into app_event (id, organization_id, scope, type, category, subject_type, subject_id, data) values
      (${`evt_${run}_${n}`}, ${primary.id}, 'plataforma', 'system.error', 'aplicacion', 'route', 'GET /api/prueba', ${db.json({ operation: "GET /api/prueba", errorCode: "42P01" })})`;
  }
  await settle();
  const platform = await db`select user_id, body from notification where event_type = 'system.error' and event_id like ${`evt_${run}_%`}`;
  check("los errores repetidos dan un solo aviso, y solo al dueño de la instancia", platform.length === 1, platform);
  check("un administrador no ve los avisos de la plataforma", !(await admin("/api/notifications?limit=100")).text.includes("/api/prueba") && !(await admin("/api/settings/notifications/history")).text.includes("/api/prueba"));
  check("la otra empresa tampoco", !(await other("/api/notifications?limit=100")).text.includes("/api/prueba"));
  if (primary.id === org) check("la dueña de la instancia sí", (await waitFor(owner, "GET /api/prueba")).length === 1);

  // ── Pantallas ──
  browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
  const open = async (name, viewport) => {
    const context = await browser.newContext({ viewport, baseURL: BASE, locale: "es-MX", timezoneId: "America/Tijuana", deviceScaleFactor: SHOTS ? 2 : 1 });
    context.setDefaultTimeout(15_000);
    await context.request.post("/api/auth/sign-in/email", { data: { email: emailOf(name), password: PASSWORD }, headers: { origin: BASE } });
    const page = await context.newPage();
    page.errors = [];
    page.on("pageerror", (error) => page.errors.push(error.message));
    return page;
  };
  const shot = (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });
  const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const bell = (page) => page.getByRole("button", { name: /^Notificaciones/ });
  const panel = (page) => page.getByRole("dialog", { name: "Notificaciones" });

  const desktop = await open("maria", { width: 1280, height: 800 });
  await desktop.goto("/inbox");
  await desktop.getByRole("button", { name: /Notificaciones: \d+ sin leer/ }).waitFor();
  await bell(desktop).focus();
  await desktop.keyboard.press("Enter");
  await panel(desktop).getByText("Espera respuesta: Ana Cliente").waitFor();
  check("la campana se abre con el teclado", true);
  await shot(desktop, "campana-escritorio");
  await desktop.keyboard.press("Escape");
  check("Escape la cierra y devuelve el foco", (await panel(desktop).count()) === 0 && await bell(desktop).evaluate((node) => node === document.activeElement));
  await bell(desktop).click();
  await panel(desktop).getByRole("link", { name: /Espera respuesta/ }).click();
  await desktop.waitForURL(new RegExp(`/inbox\\?contact=${ana}`));
  check("tocar un aviso abre su registro y lo marca leído", await until(async () => titled(await inbox(maria), "Espera respuesta")[0]?.readAt, Boolean));
  await desktop.goto("/notificaciones");
  await desktop.getByRole("button", { name: "Marcar todo como leído" }).click();
  check("marcar todo apaga el contador", (await until(async () => must("contador", await maria("/api/notifications?count=1")).unread, (n) => n === 0)) === 0);
  await desktop.goto("/settings/notifications");
  check("un asesor no abre la configuración", await desktop.getByText("no disponible para tu rol").waitFor().then(() => true, () => false));

  const settings = await open("admin", { width: 1280, height: 900 });
  await settings.goto("/settings/notifications");
  await settings.getByRole("button", { name: "Agregar regla" }).click();
  await settings.getByLabel("Nombre", { exact: true }).fill("Cotización grande");
  await settings.getByLabel("Evento").selectOption("quote.accepted");
  await settings.getByRole("button", { name: "Agregar condición" }).click();
  await settings.getByLabel("Valor de la condición 1").fill("500000");
  await settings.getByRole("button", { name: "Ver qué haría" }).click();
  await settings.getByText("$500,000.00").waitFor();
  await shot(settings, "regla-nueva");
  await settings.getByRole("button", { name: "Guardar regla" }).click();
  await settings.getByText("Cotización grande", { exact: true }).waitFor();
  check("se crea una regla desde la pantalla", true);
  await shot(settings, "reglas");
  await settings.getByRole("button", { name: "Historial de envíos" }).click();
  await settings.locator("[data-delivery=SENT]").first().waitFor();
  await shot(settings, "historial");

  await settings.getByRole("button", { name: "Correos", exact: true }).click();
  await settings.locator("#notification-email").fill("avisos@e2e.test");
  await settings.getByRole("button", { name: "Guardar correos" }).click();
  await settings.getByText("Guardado.", { exact: true }).waitFor();
  await settings.reload();
  await settings.getByRole("button", { name: "Correos", exact: true }).click();
  check("los correos que reciben avisos quedan guardados", await settings.getByRole("button", { name: "Quitar avisos@e2e.test" }).waitFor().then(() => true, () => false));
  await shot(settings, "correos");

  for (const width of [320, 390]) {
    const phonePage = await open("maria", { width, height: 780 });
    await phonePage.goto("/notificaciones");
    await phonePage.getByText("Espera respuesta: Ana Cliente").first().waitFor();
    const header = await phonePage.locator("header").first().evaluate((node) => node.scrollWidth <= node.clientWidth);
    check(`a ${width} px la página y la cabecera caben`, header && await fits(phonePage));
    await shot(phonePage, `avisos-${width}`);
    await bell(phonePage).click();
    await panel(phonePage).waitFor();
    const box = await panel(phonePage).boundingBox();
    check(`a ${width} px el panel cabe`, box.x >= 0 && box.x + box.width <= width && box.y + box.height <= 780, box);
    await shot(phonePage, `campana-${width}`);
    if (width === 390) {
      const actions = await phonePage.locator("header").first().evaluate((node) => [...node.querySelectorAll("a, button")].filter((item) => item.offsetParent).map((item) => item.getAttribute("aria-label") ?? item.textContent));
      check("arriba solo quedan menú, lupa, campana y tema", !actions.some((label) => /^(bandeja|agente)/i.test(label)), actions);
      const touch = await phonePage.context().newCDPSession(phonePage);
      await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true });
      const list = panel(phonePage).locator("[data-swipe-row]");
      // El panel se abre antes de que lleguen los avisos: contar ya daría cero.
      await list.first().waitFor();
      const before = await list.count();
      const swipe = async (dx, dy = 0) => {
        const row = await list.first().boundingBox();
        const [x, y] = [row.x + row.width / 2, row.y + 24];
        await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        for (let i = 1; i <= 8; i += 1) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }] });
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await phonePage.waitForTimeout(400);
      };
      await swipe(-50);
      check("un deslizamiento corto no borra ni abre", (await list.count()) === before && phonePage.url().endsWith("/notificaciones"), await list.count());
      await swipe(-170);
      await panel(phonePage).getByText("Notificación borrada").waitFor();
      check("deslizar la borra", (await list.count()) === before - 1, { before, after: await list.count() });
      await shot(phonePage, "campana-borrada");
      await panel(phonePage).getByRole("button", { name: "Deshacer" }).click();
      await list.nth(before - 1).waitFor();
      check("deshacer la devuelve", (await list.count()) === before);
      await swipe(170);
      await panel(phonePage).getByText("Notificación borrada").waitFor();
      await phonePage.reload();
      await bell(phonePage).click();
      check("al recargar sigue borrada", before === 1 || (await list.nth(before - 2).waitFor().then(() => true)) && (await list.count()) === before - 1, await list.count());
    }
    await phonePage.keyboard.press("Escape");
    await phonePage.getByRole("button", { name: "Mis preferencias" }).click();
    await phonePage.getByText("Qué quiero saber").waitFor();
    check(`a ${width} px las preferencias caben`, await fits(phonePage));
    check(`a ${width} px sin errores en pantalla`, phonePage.errors.length === 0, phonePage.errors);
    await phonePage.context().close();
  }
  check("sin errores en las pantallas de escritorio", desktop.errors.length + settings.errors.length === 0, [desktop.errors, settings.errors]);
} catch (error) {
  check("el recorrido termina", false, error instanceof Error ? error.stack : error);
} finally {
  await browser?.close();
  await db.end();
}
console.log(failures ? `\n${failures} fallo(s)` : "\nTodo bien");
process.exit(failures ? 1 : 0);

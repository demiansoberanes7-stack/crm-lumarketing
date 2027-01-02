/**
 * Microinteracciones en computadora y en un teléfono emulado. Requiere
 * FUNCIONES_NUEVAS=efectos (o todas) en la app. SHOTS=<carpeta> guarda capturas.
 */
import { chromium, devices } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const local = (url) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
if (!local(BASE) || !local(process.env.DATABASE_URL)) throw new Error("Solo contra localhost");
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => undefined });
const run = Date.now().toString(36);
let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures++; console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`); };
const until = async (test, ms = 8_000) => { const end = Date.now() + ms; while (Date.now() < end) { const value = await test(); if (value) return value; await new Promise((r) => setTimeout(r, 80)); } return null; };
const shot = (page, name) => process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/efectos-${name}.png` }) : undefined;

const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"], ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
const problems = [];
const watch = (page) => page.on("pageerror", (error) => problems.push(error.message));
try {
  const context = await browser.newContext({ baseURL: BASE, locale: "es-MX", viewport: { width: 1280, height: 800 }, permissions: ["clipboard-read", "clipboard-write", "microphone"] });
  const api = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    const json = await res.json().catch(() => null);
    if (res.status() >= 400) throw new Error(`${method} ${path}: ${res.status()} ${JSON.stringify(json)}`);
    return json;
  };
  await api("/api/auth/sign-up/email", "POST", { email: `efectos-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña Efectos" });
  await api("/api/auth/organization", "POST", { name: `Efectos ${run}` });
  const [{ org, id: user }] = await sql`select m.organization_id as org, u.id from member m join "user" u on u.id = m.user_id where u.email = ${`efectos-${run}@e2e.test`}`;
  await api("/api/modulo-insumos", "POST", { name: "Cera", unit: "kg", unitPriceCents: null, minimumQuantity: 5, openingQuantity: 7 });
  await api("/api/catalog", "POST", { name: "Casa Prueba", tipo: "producto", price: 5000 });
  const { branch } = await api("/api/branches", "POST", { name: "Centro" });
  for (const days of [0, 1, 2]) {
    const { taskId } = await api("/api/tareas", "POST", { title: `Tarea ${days}`, estado: "terminado", assigneeId: user });
    await sql`update project_task set assignee_id = ${user}, updated_at = (now() at time zone 'utc') - make_interval(days => ${days}) where id = ${taskId}`;
  }
  const { contact } = await api("/api/contacts", "POST", { name: "Ana Prueba", phone: `52664${String(Date.now()).slice(-7)}` });
  await sql`insert into conversation (id, organization_id, contact_id, channel, last_inbound_at, last_message_at) values (${`cv_${run}`}, ${org}, ${contact.id}, 'whatsapp', now() at time zone 'utc', now() at time zone 'utc')`;
  await sql`insert into message (id, organization_id, conversation_id, direction, text, status) values (${`m_${run}`}, ${org}, ${`cv_${run}`}, 'in', 'Hola', 'delivered')`;

  // ── Computadora ──
  const page = await context.newPage(); watch(page);
  await page.addInitScript(() => sessionStorage.setItem("crm.quick-start", "1"));
  await page.goto("/inicio");
  check("racha: 3 días de tareas terminadas", await page.locator('[data-fx="streak"]').getByText("3", { exact: true }).waitFor({ timeout: 10_000 }).then(() => true, () => false));
  await shot(page, "racha");
  await page.route("**/api/copilot/chat", async (route) => { await new Promise((r) => setTimeout(r, 1_500)); await route.fulfill({ json: { response: "Listo" } }); });
  await page.getByLabel("Mensaje para el agente").fill("¿Qué tareas vencen?");
  await page.getByRole("button", { name: "Enviar" }).click();
  check("la IA escribe: burbuja de tres puntos", await page.locator('[data-fx="typing"] .fx-dot').first().waitFor({ timeout: 3_000 }).then(() => true, () => false));

  await page.goto("/modulo-insumos");
  await page.locator('[data-fx="battery"]').waitFor();
  check("insumo: nivel en batería", (await page.locator('[data-fx="battery"] .fx-charge').getAttribute("style")).includes("70%"));
  const glider = page.locator('[data-fx="tab-glider"]');
  const box = async () => { const b = await glider.boundingBox(); return b && Math.round(b.x); };
  const tabs = page.getByRole("tablist", { name: "Secciones de Insumos" }).getByRole("tab");
  const start = await box();
  await tabs.nth(1).click();
  const second = await tabs.nth(1).boundingBox();
  check("pestañas: la gota llega a la elegida", start !== null && await until(async () => Math.abs((await box()) - Math.round(second.x)) <= 1), { start, now: await box(), second });
  await shot(page, "pestanas");

  await page.goto("/catalog");
  const photo = page.locator("[data-tilt]").first();
  await photo.waitFor();
  const at = await photo.boundingBox();
  await page.mouse.move(at.x + 8, at.y + 8); await page.mouse.move(at.x + 12, at.y + 12);
  check("tarjeta: la foto se inclina con el ratón", (await photo.getAttribute("style"))?.includes("--rx"));
  await page.mouse.move(2, 2);
  check("y se endereza al salir", await until(async () => !((await photo.getAttribute("style")) ?? "").includes("--rx")));

  await page.goto("/agent");
  const range = page.locator("#agent-wait");
  await page.getByRole("tab").first().waitFor();
  const seenRange = () => range.waitFor({ timeout: 1_200 }).then(() => true, () => false);
  if (!(await seenRange())) for (const tab of await page.getByRole("tab").all()) { await tab.click(); if (await seenRange()) break; }
  await range.scrollIntoViewIfNeeded();
  const bar = await range.boundingBox();
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2); await page.mouse.down(); await page.mouse.move(bar.x + bar.width * 0.8, bar.y + bar.height / 2, { steps: 5 });
  const bubble = page.locator('[data-fx="range"]');
  check("barra: la burbuja enseña el valor", await until(async () => (await bubble.getAttribute("data-on")) !== null && (await bubble.textContent()) === (await range.inputValue())), await bubble.textContent());
  await shot(page, "barra");
  await page.mouse.up();
  check("y se va al soltar", await until(async () => (await bubble.getAttribute("data-on")) === null));

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByLabel("Buscar en todo el CRM").fill("agregar");
  check("buscador: también ofrece acciones", await page.locator("[data-palette-index]").getByText("Agregar prospecto").waitFor({ timeout: 5_000 }).then(() => true, () => false));
  await page.keyboard.press("Escape");

  // Aviso que llega con el CRM abierto.
  await page.goto("/contacts");
  await page.getByRole("button", { name: /^Notificaciones/ }).waitFor();
  await page.waitForTimeout(1_500);
  await sql`insert into notification (id, organization_id, scope, user_id, event_id, delivered_at, event_type, module, priority, title, body, href) values (${`nt_${run}`}, ${org}, 'empresa', ${user}, ${`ev_${run}`}, now() at time zone 'utc', 'conversation.handoff', 'bandeja', 'media', 'Seguimiento humano a Ana', '', '/inbox')`;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const island = page.locator('[data-fx="island"]');
  check("llega un aviso: sale la píldora con su título", await island.getByText("Seguimiento humano a Ana").waitFor({ timeout: 6_000 }).then(() => true, () => false));
  check("y suena la campana", await page.getByRole("button", { name: /Notificaciones: 1 sin leer/ }).locator(".fx-ring").count() === 1);
  await page.waitForTimeout(500); await shot(page, "pildora");
  check("la píldora se va sola", await until(async () => (await island.count()) === 0, 8_000));
  await page.goto("/notificaciones");
  await page.getByRole("button", { name: /^Borrar: Seguimiento/ }).click();
  const undo = page.locator('[data-fx="undo"]');
  check("borrar: cuenta regresiva para deshacer", await undo.waitFor({ timeout: 4_000 }).then(() => true, () => false));
  await page.mouse.move(2, 2);
  check("al vaciarse se quita «Deshacer»", await until(async () => (await page.getByRole("button", { name: "Deshacer" }).count()) === 0, 13_000));

  // Emojis y nota de voz.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/inbox?contact=${contact.id}`);
  const write = page.getByPlaceholder("Escribe una respuesta…");
  await write.fill("Hola Ana");
  await page.getByRole("button", { name: "Agregar emoji" }).click();
  await page.waitForTimeout(700); await shot(page, "emojis");
  await page.getByRole("button", { name: "Agregar 🏠" }).first().click();
  check("emoji: se escribe donde va el cursor y no se envía", (await write.inputValue()) === "Hola Ana🏠" && (await sql`select count(*)::int as n from message where conversation_id = ${`cv_${run}`}`)[0].n === 1, await write.inputValue());
  await write.fill("");
  const mic = page.getByRole("button", { name: "Grabar nota de voz" });
  if (await mic.count()) {
    await mic.click();
    const bars = page.locator('[data-fx="voice"] .fx-bar');
    check("nota de voz: las barras siguen al micrófono", await until(async () => (await bars.evaluateAll((items) => items.some((item) => Number(/scaleY\(([\d.]+)\)/.exec(item.style.transform)?.[1] ?? 0) > 0.13)))));
    await shot(page, "voz");
    await page.getByRole("button", { name: "Descartar nota de voz" }).click();
  } else check("nota de voz disponible", false);

  // ── Teléfono ──
  const phone = await browser.newContext({ ...devices["iPhone 13"], baseURL: BASE, locale: "es-MX", storageState: await context.storageState() });
  const mobile = await phone.newPage(); watch(mobile);
  await mobile.addInitScript(() => { sessionStorage.setItem("crm.quick-start", "1"); Object.defineProperty(navigator, "standalone", { value: true }); });
  const touch = await phone.newCDPSession(mobile);
  const finger = (type, x, y) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });

  await mobile.goto("/prospectos");
  await mobile.locator("main h1, main h2").first().waitFor();
  await mobile.waitForTimeout(800);
  let refreshed = 0;
  mobile.on("request", (request) => { if (request.url().includes("/api/contacts")) refreshed++; });
  await finger("touchStart", 190, 330);
  for (const y of [345, 380, 440, 510, 560]) { await finger("touchMove", 190, y); await mobile.waitForTimeout(30); }
  check("jalar hacia abajo: sale el indicador", await mobile.locator('[data-fx="pull"]').count() === 1);
  await shot(mobile, "jalar");
  await finger("touchEnd");
  check("y al soltar se actualiza la lista", await until(() => refreshed > 0), refreshed);

  await mobile.goto("/catalog");
  const card = mobile.locator("[data-hold-menu]").first();
  if (await card.waitFor({ timeout: 10_000 }).then(() => true, () => false)) {
    const c = await card.locator("[data-tilt]").boundingBox();
    await finger("touchStart", c.x + 60, c.y + 60); await mobile.waitForTimeout(650); await finger("touchEnd");
    check("mantener presionado: abre el menú y no la ficha", await mobile.getByRole("menuitem", { name: /Ficha técnica/ }).isVisible(), mobile.url());
    await shot(mobile, "menu");
  } else { await shot(mobile, "inventario"); check("tarjetas del inventario en el teléfono", false); }

  await mobile.goto("/branches");
  const removeBranch = async () => {
    const direct = mobile.getByRole("button", { name: /Eliminar.*Centro|Eliminar sucursal/ }).first();
    if (!(await direct.isVisible().catch(() => false))) await mobile.getByText("Centro").first().click();
    await direct.click();
  };
  await removeBranch();
  const slide = mobile.locator('[data-fx="slide"]');
  await slide.waitFor({ timeout: 6_000 });
  await mobile.waitForTimeout(600); await shot(mobile, "deslizar");
  const handle = await slide.getByRole("button").boundingBox();
  const width = (await slide.boundingBox()).width;
  const drag = async (to) => { await finger("touchStart", handle.x + 20, handle.y + 20); for (let i = 1; i <= 6; i++) { await finger("touchMove", handle.x + 20 + (to * i) / 6, handle.y + 20); await mobile.waitForTimeout(25); } await finger("touchEnd"); };
  const exists = async () => (await sql`select count(*)::int as n from branch where id = ${branch.id}`)[0].n === 1;
  await drag(width * 0.4);
  await mobile.waitForTimeout(600);
  check("deslizar a medias no borra", await exists() && await slide.isVisible());
  await drag(width);
  check("deslizar hasta el final confirma", await until(async () => !(await exists())));
  await phone.close();

  // ── Letrero que se apila: copiar el enlace de una propiedad ──
  await page.goto("/catalog");
  const share = page.getByRole("button", { name: /Compartir inventario/ });
  if (await share.waitFor({ timeout: 6_000 }).then(() => true, () => false)) {
    await share.click();
    const on = page.getByRole("button", { name: /Activar|Encender/ }).or(page.getByRole("switch")).first();
    if (await on.isVisible().catch(() => false)) await on.click();
    const copy = page.getByRole("button", { name: /^Copiar/ }).first();
    if (await copy.waitFor({ timeout: 6_000 }).then(() => true, () => false)) await copy.click();
  }
  check("copiar un enlace: sale el letrero", await page.locator('[data-fx="toasts"] li').getByText("Enlace copiado").waitFor({ timeout: 4_000 }).then(() => true, () => false));
  await shot(page, "letrero");

  // ── Movimiento reducido ──
  const calm = await browser.newContext({ baseURL: BASE, locale: "es-MX", reducedMotion: "reduce", storageState: await context.storageState() });
  const still = await calm.newPage(); watch(still);
  await sql`update notification set dismissed_at = null where id = ${`nt_${run}`}`.catch(() => undefined);
  await still.goto("/notificaciones");
  await still.getByRole("button", { name: /^Borrar: Seguimiento/ }).click();
  await still.getByRole("button", { name: "Deshacer" }).waitFor();
  await still.waitForTimeout(1_500);
  check("con movimiento reducido «Deshacer» no tiene límite", await still.getByRole("button", { name: "Deshacer" }).isVisible() && await still.locator('[data-fx="undo"]').count() === 0);
  check("ninguna pantalla lanzó errores", problems.length === 0, problems);
} catch (error) {
  failures++;
  console.log("FAIL el recorrido se detuvo:", error instanceof Error ? error.message : error);
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallos` : "\nTodo bien");
process.exit(failures ? 1 : 0);

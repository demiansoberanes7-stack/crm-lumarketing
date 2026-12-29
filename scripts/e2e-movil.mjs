/**
 * E2E de uso en el teléfono: nada se mueve de lado, el menú no se recorta, el
 * pipeline se opera sin filtros y citas/tareas se editan con el lápiz.
 *
 * Uso: APP_BASE_URL=http://localhost:3101 node scripts/e2e-movil.mjs
 * Requiere la app viva con AGENDA=on. SHOTS=<carpeta> guarda capturas.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import { sinAccesosRapidos } from "./lib/accesos-rapidos.mjs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!new Set(["localhost", "127.0.0.1", "::1"]).has(new URL(BASE).hostname)) {
  throw new Error("e2e-movil solo puede ejecutarse contra localhost");
}
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const ok = (name, cond, extra = "") => {
  if (!cond) failures++;
  console.log(`  ${cond ? "✓" : "✗"} ${name}${!cond && extra ? ` — ${extra}` : ""}`);
};

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}
);
const context = await browser.newContext({ serviceWorkers: "block",
  viewport: { width: 390, height: 700 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  timezoneId: "America/Tijuana",
});
await sinAccesosRapidos(context);
context.setDefaultTimeout(20_000);
context.setDefaultNavigationTimeout(90_000);
await context.route("**/api/events*", (route) => route.abort());
const api = async (path, method = "GET", data) => {
  const res = await context.request.fetch(`${BASE}${path}`, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
  const body = await res.json().catch(() => null);
  if (!res.ok()) throw new Error(`${method} ${path}: HTTP ${res.status()} ${JSON.stringify(body)}`);
  return body;
};
const credentials = { email: "e2e@zorro.test", password: "password-e2e-123" };
await api("/api/auth/sign-in/email", "POST", credentials).catch(() =>
  api("/api/auth/sign-up/email", "POST", { ...credentials, name: "Operador E2E" })
);

const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const shot = (name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
const visit = async (path) => {
  await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
};

/** En el teléfono los botones y filtros de cada módulo viven detrás de «Opciones». */
const options = async (own = page) => {
  const toggle = own.locator("[data-phone-toggle]:visible").first();
  // Con un solo botón no hay «Opciones»: el botón ocupa su lugar.
  await toggle.or(own.locator("main header [data-add]").locator("visible=true").first()).first().waitFor();
  if (!(await toggle.isVisible())) return;
  // Recién cargada, la pantalla puede ignorar el primer toque: se repite hasta que abre.
  for (let tries = 0; tries < 20 && (await toggle.getAttribute("aria-expanded")) === "false"; tries++) {
    await toggle.tap();
    await own.waitForTimeout(250);
  }
};

/** Safari encoge el viewport visual; Chromium no abre teclado y se simula. */
const keyboard = (height) => page.evaluate((next) => {
  if (next) Object.defineProperty(window.visualViewport, "height", { configurable: true, get: () => next });
  else delete window.visualViewport.height;
  window.visualViewport.dispatchEvent(new Event("resize"));
}, height);

console.log("== Datos ==");
const run = Date.now().toString(36);
const longName = `RENACER-SUMA + HOGAR capacitación comercial ${run}`;
const { contact: lead } = await api("/api/contacts", "POST", { name: `Prospecto ${run}`, phone: `52664${String(Date.now()).slice(-7)}` });
// Sin canal conectado no hay chats: se escribe uno en la base de pruebas.
if (process.env.DATABASE_URL) {
  const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => undefined });
  const [{ org }] = await sql`select organization_id as org from contact where id = ${lead.id}`;
  await sql`insert into conversation (id, organization_id, contact_id, channel, last_message_at, last_inbound_at) values (${`cv_${run}`}, ${org}, ${lead.id}, 'whatsapp', now(), now()) on conflict do nothing`;
  const [chat] = await sql`select id from conversation where contact_id = ${lead.id} limit 1`;
  for (let i = 0; i < 24; i++) await sql`insert into message (id, organization_id, conversation_id, direction, type, text, status) values (${`ms_${run}_${i}`}, ${org}, ${chat.id}, 'in', 'text', ${`Mensaje de prueba ${i}`}, 'delivered')`;
  await sql`update conversation set last_message_at = now(), last_inbound_at = now() where id = ${chat.id}`;
  await sql.end();
}
const { projectId } = await api("/api/projects", "POST", { name: longName, notas: "Este proyecto acompaña a la inmobiliaria durante su primer ciclo." });
const taskTitle = `Confirmar calendario y horarios de capacitación con el equipo ${run}`;
const { taskId } = await api(`/api/projects/${projectId}/tasks`, "POST", {
  title: taskTitle, prioridad: "alta", estado: "pendiente",
});
const cita = `CITA DE CUARTO EN RENTA EN BRISAS ${run}`;
// Se pide un hueco libre de verdad: el horario de atención depende del negocio.
const probe = await context.request.post(`${BASE}/api/bookings`, {
  headers: { origin: BASE },
  data: { kind: "session", startUtc: new Date(Date.now() - 86_400_000).toISOString(), title: "sonda", durationMinutes: 30 },
});
const { slots = [] } = await probe.json();
if (!slots[0]) throw new Error(`Sin huecos libres para la cita de prueba (HTTP ${probe.status()})`);
await api("/api/bookings", "POST", { kind: "session", startUtc: slots[0].startUtc, title: cita, location: "Presencial", durationMinutes: 30 });

console.log("== Pipeline ==");
await visit("/pipeline");
await page.locator("[data-pipeline-mobile] li").first().waitFor();
ok("el buscador y las etapas quedan a la vista", (await page.locator("main input").count()) === 1 && (await page.getByRole("group", { name: "Etapas del pipeline" }).isVisible()));
const firstCard = await page.locator("[data-pipeline-mobile] li").first().boundingBox();
ok("la primera oportunidad se ve sin desplazar", firstCard !== null && firstCard.y + 80 < 700, JSON.stringify(firstCard));
await shot("pipeline");
const stageSelect = page.locator("[data-pipeline-mobile] li select").first();
const leadLabel = await stageSelect.evaluate((el) => el.closest("label").textContent.split("Etapa de ")[1]?.slice(0, 12) ?? "");
const stageIds = await stageSelect.locator("option").evaluateAll((els) => els.map((el) => el.value));
const current = await stageSelect.inputValue();
const target = stageIds.find((value) => value !== current);
await Promise.all([
  page.waitForResponse((res) => res.url().includes("/api/pipeline/leads/") && res.request().method() === "PATCH" && res.ok()),
  stageSelect.selectOption(target),
]);
const board = await api("/api/pipeline/board?pipeline=prospectos");
ok("mover de etapa desde la tarjeta se guarda", board.leads.some((lead) => lead.stageId === target && lead.contact.name.startsWith(leadLabel.slice(0, 6))));
await visit("/pipeline?search=zzz-nadie");
await page.getByText("Ninguna oportunidad coincide con «zzz-nadie».").waitFor();
await page.getByRole("button", { name: "Limpiar búsqueda" }).click();
ok("un filtro que llega por enlace se puede quitar", await page.locator("[data-pipeline-mobile] li").first().waitFor().then(() => true, () => false));

console.log("== Menú lateral ==");
await page.getByRole("button", { name: "Abrir menú de navegación" }).click();
await page.waitForTimeout(400);
const drawer = await page.evaluate(() => {
  const aside = document.querySelector("aside");
  const box = aside.getBoundingClientRect();
  const active = aside.querySelector('[aria-current="page"]').getBoundingClientRect();
  const nav = aside.querySelector("nav").getBoundingClientRect();
  return { top: box.top, gap: innerHeight - box.bottom, activeInside: active.top >= nav.top && active.bottom <= nav.bottom };
});
ok("llega al borde inferior de la pantalla", drawer.top === 0 && Math.abs(drawer.gap) <= 1, JSON.stringify(drawer));
ok("la sección actual se ve completa", drawer.activeInside);
await shot("menu");

console.log("== Tareas y proyecto ==");
await visit(`/projects?projectId=${projectId}&taskId=${taskId}`);
const title = page.getByRole("heading", { level: 1, name: longName });
await title.waitFor();
const titleWidth = await title.evaluate((el) => el.getBoundingClientRect().width);
ok("el título del proyecto usa el ancho de la pantalla", titleWidth > 300, `${titleWidth}px`);
await shot("proyecto");
await visit("/tareas");
const row = page.getByRole("listitem", { name: `Tarea: ${taskTitle}` });
await row.getByRole("button", { expanded: false }).first().click();
await row.getByRole("button", { name: "Editar prioridad" }).click();
await row.getByRole("group", { name: "Prioridad" }).getByRole("button", { name: "Baja" }).tap();
await row.getByRole("button", { name: "Guardar" }).click();
await row.getByRole("button", { name: "Editar prioridad" }).waitFor();
await row.getByRole("button", { name: "Editar horario" }).click();
await row.getByLabel("Inicio").fill("2027-01-10T10:00");
ok("un horario a medias no se puede guardar", await row.getByRole("button", { name: "Guardar" }).isDisabled());
await row.getByRole("button", { name: "Cancelar" }).click();
await row.scrollIntoViewIfNeeded();
await shot("tarea");
const saved = (await api("/api/tareas?archived=true")).tasks.find((item) => item.id === taskId);
ok("el lápiz guarda solo ese dato", saved.priority === "baja" && saved.title === taskTitle && saved.estado === "pendiente", JSON.stringify(saved));

console.log("== Cita ==");
await visit("/bookings");
const event = page.locator("main button", { hasText: cita }).or(page.getByRole("button", { name: cita })).first();
await event.waitFor({ state: "attached" });
await event.click();
const dialog = page.getByRole("dialog", { name: `Detalle de ${cita}` });
await dialog.waitFor();
ok("no hay formulario repetido", (await dialog.locator("input, select, textarea").count()) === 0);
await shot("cita");
await dialog.getByRole("button", { name: "Editar lugar o modalidad" }).click();
await dialog.getByLabel("Lugar o modalidad", { exact: true }).fill("Oficina centro");
await page.route("**/api/bookings/*", (route) => route.request().method() === "PATCH" ? route.abort() : route.continue(), { times: 1 });
await dialog.getByRole("button", { name: "Guardar" }).click();
await dialog.getByRole("alert").first().waitFor();
ok("si falla, el texto escrito no se pierde", (await dialog.getByLabel("Lugar o modalidad", { exact: true }).inputValue()) === "Oficina centro");
await dialog.getByRole("button", { name: "Guardar" }).click();
await dialog.getByText("Oficina centro").waitFor();
ok("el lápiz guarda el lugar", await dialog.getByRole("button", { name: "Editar lugar o modalidad" }).isVisible());
ok("las acciones se conservan", await dialog.getByRole("button", { name: "Eliminar cita" }).isVisible() && await dialog.getByRole("button", { name: "No se realizó" }).isVisible());

console.log("== Asistente ==");
await visit("/inicio");
await page.getByText("¿En qué estás pensando hoy?").waitFor();
const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Tijuana" }).format(new Date()));
const greeting = hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
ok("saluda con la hora del teléfono", await page.getByText(`¡${greeting}`).waitFor().then(() => true, () => false), greeting);
ok("sin historial ni sugerencias", (await page.getByText(/Ver historial|Cuántos leads/).count()) === 0);
await shot("asistente");

console.log("== Clientes ==");
await visit("/prospectos");
await page.locator("[data-contact-list] li").first().waitFor();
const rows = await page.locator("[data-contact-list] li").evaluateAll((items) => items.map((item) => ({ height: item.offsetHeight, wide: item.scrollWidth > item.clientWidth + 1 })));
ok("cada contacto es un renglón que cabe y se toca cómodo", rows.every((row) => row.height >= 64 && row.height <= 130 && !row.wide), JSON.stringify(rows.slice(0, 3)));
await shot("clientes");

console.log("== Bandeja con teclado ==");
await visit("/inbox");
await page.locator("main ul button", { hasText: /\d/ }).first().waitFor();
const conversations = (await api("/api/conversations")).conversations;
await visit(`/inbox?contact=${conversations[0].contact.id}`);
await page.locator("[data-message-thread]").waitFor();
// Chromium no abre teclado: se simula lo que Safari informa (la ventana mide lo
// mismo y el viewport visual encoge).
// El aviso de «ventana cerrada» depende de la edad del último mensaje, no del diseño.
const threadHeight = () => page.locator("[data-message-thread]").evaluate((el) => ({
  height: el.clientHeight + ([...document.querySelectorAll("main p")].find((p) => p.textContent.startsWith("Ventana de WhatsApp cerrada"))?.offsetHeight ?? 0), bottom: Math.round(el.scrollHeight - el.scrollTop - el.clientHeight),
}));
await page.getByPlaceholder("Escribe una respuesta").tap();
await keyboard(400);
await page.waitForTimeout(400);
const withKeyboard = await threadHeight();
ok("la conversación ocupa la mayor parte del espacio libre", withKeyboard.height >= 295, JSON.stringify(withKeyboard));
ok("el último mensaje queda a la vista", withKeyboard.bottom <= 1, JSON.stringify(withKeyboard));
await shot("chat-teclado");
await page.evaluate(() => document.activeElement.blur());
await keyboard(null);
await page.waitForTimeout(300);
const open = await threadHeight();
ok("sin teclado, la conversación usa casi toda la pantalla", open.height >= 580, JSON.stringify(open));
await shot("chat");
await page.getByRole("button", { name: "Volver a las conversaciones" }).tap();
ok("al volver a la lista regresa el menú", await page.getByRole("button", { name: "Abrir menú de navegación" }).isVisible());

console.log("== El teclado se abre encima, sin mover la pantalla ==");
const boxes = (own) => page.evaluate((selectors) => selectors.map((selector) => {
  const box = document.querySelector(selector)?.getBoundingClientRect();
  return box ? [box.top, box.left, box.width, box.height].map(Math.round) : null;
}), own);
for (const path of ["/inbox", "/contacts", "/catalog", "/pipeline", "/tareas"]) {
  await visit(path);
  const field = page.locator('main input[placeholder^="Buscar"]').first();
  await field.waitFor();
  await page.waitForTimeout(700);
  const watched = [".app-shell", ".app-shell header", "main", 'main input[placeholder^="Buscar"]'];
  const before = await boxes(watched);
  await field.tap();
  await keyboard(400);
  await page.waitForTimeout(300);
  const after = await boxes(watched);
  ok(`${path}: al buscar nada cambia de lugar ni de tamaño`, JSON.stringify(before) === JSON.stringify(after), JSON.stringify({ before, after }));
  await shot(`teclado${path.replaceAll("/", "-")}`);
  await keyboard(null);
}

console.log("== Formularios ==");
/** La ventana cabe en la pantalla, no se mueve de lado y deja fijos el título y los botones. */
const checkForm = async (name, own = page) => {
  const panel = own.locator(".sheet-overlay > *").last();
  await panel.waitFor();
  // La hoja entra animada: se mide ya en su sitio.
  await panel.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
  const measure = () => panel.evaluate((el) => {
    const view = window.visualViewport;
    const head = el.querySelector(".sheet-head, .form-dialog-header");
    const foot = el.querySelector(".sheet-foot, .form-dialog-footer");
    const inside = (part) => {
      const box = part.getBoundingClientRect();
      return box.top >= -1 && box.bottom <= view.height + 1 && box.left >= -1 && box.right <= view.width + 1;
    };
    const scrollers = [el, ...el.querySelectorAll(".form-dialog-scroll")];
    const wide = [...el.querySelectorAll("input, select, textarea, button")].filter((field) => {
      const box = field.getBoundingClientRect();
      return box.width > 0 && box.right > view.width + 1;
    });
    for (const scroller of scrollers) { scroller.scrollLeft = 60; }
    return {
      head: inside(head), foot: inside(foot), sideways: scrollers.some((scroller) => scroller.scrollLeft > 0),
      wide: wide.map((field) => field.id || field.textContent || field.tagName),
      scrollers: scrollers.map((scroller) => { scroller.scrollTop = scroller.scrollHeight; return scroller.scrollTop; }),
    };
  });
  const top = await measure();
  await shot(`form-${name.replace(/\W+/g, "-")}`);
  const bottom = await measure();
  const good = (state) => state.head && state.foot && !state.sideways && state.wide.length === 0;
  ok(`${name}: título y botones fijos`, good(top) && good(bottom), JSON.stringify({ top, bottom }));
};

await visit("/balance");
await options();
const register = async (kind) => {
  await page.locator("main header").getByRole("button", { name: "Registrar", exact: true }).tap();
  await page.locator(`[data-register-option=${kind}]`).tap();
};
const next = () => page.getByRole("button", { name: "Siguiente", exact: true }).tap();
await register("pago");
ok("al abrir un formulario las opciones se guardan solas", (await page.locator("[data-phone-toggle]:visible").getAttribute("aria-expanded")) === "false");
await checkForm("Registrar pago, paso 1");
await next();
ok("sin decir quién paga no avanza, y dice qué falta", (await page.locator(".sheet-overlay").getByRole("alert").innerText()).includes("Elige quién paga"));
await page.getByRole("checkbox", { name: /Ingreso general/ }).check();
await next();
await checkForm("Registrar pago, paso 2");
ok("el monto abre el teclado con punto", (await page.locator("#payment-monto").getAttribute("inputmode")) === "decimal");
const guide = page.locator("[data-form-guide]");
/** Textos de ayuda que no caben en su campo. */
const cutPlaceholders = (scope) => page.locator(`${scope} input[placeholder]`).locator("visible=true").evaluateAll((inputs) => inputs.filter((input) => {
  const style = getComputedStyle(input);
  const text = document.createElement("span");
  text.textContent = input.placeholder;
  Object.assign(text.style, { position: "fixed", whiteSpace: "nowrap", fontFamily: style.fontFamily, fontWeight: style.fontWeight, letterSpacing: style.letterSpacing, fontSize: getComputedStyle(input, "::placeholder").fontSize });
  document.body.append(text);
  const width = text.getBoundingClientRect().width;
  text.remove();
  return width > input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
}).map((input) => input.placeholder));
/** Título, X y pasos de la ventana que la barra de avance (u otra cosa) está tapando. */
const hiddenHead = () => page.evaluate(() => {
  const parts = document.querySelectorAll(".sheet-overlay :is(.sheet-head, .form-dialog-header) :is(h2, h3, button), .sheet-overlay .form-dialog-pill[aria-current]");
  return [...parts].filter((part) => {
    const box = part.getBoundingClientRect();
    if (!box.width) return false;
    return [box.top + 3, box.bottom - 3].some((y) => !part.contains(document.elementFromPoint(box.left + box.width / 2, y)));
  }).map((part) => part.getAttribute("aria-label") || part.textContent.trim());
});
/** Recorre el formulario con «siguiente»: cada campo queda entre la barra y el teclado, sin hueco debajo. */
const walkForm = async (name, first) => {
  await first.tap();
  await guide.waitFor();
  await keyboard(400);
  const bad = [];
  const cut = await cutPlaceholders("[data-filling]");
  ok(`${name}: los textos de ayuda caben completos`, cut.length === 0, cut.join(" | "));
  let steps = 0;
  for (; steps < 60; steps++) {
    // El campo se desliza a su lugar junto con el teclado: se mide cuando termina.
    await page.waitForTimeout(380);
    const head = await hiddenHead();
    const state = await page.evaluate(() => {
      const bar = document.querySelector("[data-form-guide]").getBoundingClientRect();
      const sheet = document.querySelector(".sheet-overlay[data-filling]");
      const head = sheet?.querySelector(".sheet-head")?.getBoundingClientRect().bottom ?? sheet?.querySelector(".form-dialog-scroll")?.getBoundingClientRect().top ?? 0;
      const field = document.activeElement;
      const box = field.getBoundingClientRect();
      const typed = field.matches("textarea, input:not([type=date]):not([type=time])");
      const scope = document.querySelector("[data-filling]");
      const covering = document.elementFromPoint(box.left + box.width / 2, box.top + 12);
      return {
        covered: !field.contains(covering) && !covering?.closest("label"),
        field: document.querySelector("[data-form-guide] p").innerText.replace("\n", " · "),
        visible: box.top >= bar.bottom - 1 && box.top + Math.min(box.height, 60) <= (typed ? 400 : window.innerHeight),
        fills: scope?.getBoundingClientRect().bottom >= window.innerHeight - 20,
        still: Math.abs(bar.top - head) <= 1 && window.scrollY === 0 && window.scrollX === 0,
      };
    });
    if (head.length) bad.push({ field: state.field, head });
    if (state.covered || !state.visible || !state.fills || !state.still) bad.push(state);
    const next = page.getByRole("button", { name: "Campo siguiente" });
    if (await next.isDisabled()) break;
    await next.tap();
  }
  ok(`${name}: se llena campo por campo (${steps + 1}) sin hueco ni saltos, con el título y los pasos a la vista`, bad.length === 0 && steps > 0 && steps < 60, JSON.stringify(bad.slice(0, 3)));
  await page.getByRole("button", { name: "Listo" }).tap();
  await guide.waitFor({ state: "detached" });
  await keyboard(null);
};
const sheetParts = [".sheet-overlay > *", ".sheet-head", ".sheet-foot", "#payment-monto"];
const still = await boxes(sheetParts);
await page.locator("#payment-monto").tap();
await guide.waitFor();
await keyboard(400);
await page.waitForTimeout(300);
const typing = await boxes(sheetParts);
const frame = (parts) => JSON.stringify(parts.slice(0, 3));
ok("el formulario no cambia de lugar ni de tamaño al abrirse el teclado", frame(still) === frame(typing), JSON.stringify({ still, typing }));
const field = typing[3];
ok("el campo queda hacia el centro de lo que se ve", field[0] + field[3] / 2 > 120 && field[0] + field[3] / 2 < 330, JSON.stringify(field));
await shot("form-teclado");
await page.keyboard.press("Enter");
ok("«Siguiente» del teclado pasa al campo de al lado", (await guide.innerText()).includes("Método de pago"), await guide.innerText());
await page.getByRole("button", { name: "Listo" }).tap();
await keyboard(null);
ok("al terminar vuelven el título y Guardar", await page.locator(".sheet-foot").getByRole("button", { name: "Guardar" }).isVisible() && await page.locator(".sheet-head").isVisible());
await walkForm("Registrar pago", page.locator("#payment-monto"));
await page.locator(".sheet-overlay").getByRole("button", { name: "Transferencia" }).tap();
ok("el método de pago se elige de un toque", (await page.locator(".sheet-overlay").getByRole("button", { name: "Transferencia" }).getAttribute("aria-pressed")) === "true");
await page.locator("#payment-monto").fill("1250.50");
await page.getByRole("button", { name: "Listo" }).tap();
const [payment] = await Promise.all([
  page.waitForRequest((request) => request.url().endsWith("/api/charges") && request.method() === "POST"),
  page.locator(".sheet-foot").getByRole("button", { name: "Guardar" }).tap(),
]);
ok("el pago se guarda con lo elegido", payment.postDataJSON().metodo === "Transferencia" && payment.postDataJSON().monto === 125050);
ok("el servidor acepta el pago", (await payment.response())?.ok() === true);
await page.locator(".sheet-overlay").waitFor({ state: "detached" });
await register("gasto");
await checkForm("Agregar gasto, paso 1");
await next();
ok("sin decir en qué se gastó no avanza", (await page.locator("[data-step-dialog] [role=alert]").innerText()).includes("en qué se gastó"));
await page.locator("#expense-descripcion").fill("Recibo de luz");
await page.getByRole("button", { name: "Listo" }).tap();
await next();
await checkForm("Agregar gasto, paso 2");
await page.getByRole("button", { name: "Atrás" }).tap();
ok("al volver atrás no se pierde lo escrito", (await page.locator("#expense-descripcion").inputValue()) === "Recibo de luz");
await page.getByRole("button", { name: "Atrás" }).tap();
await page.locator("[data-register-option=cuenta]").tap();
await checkForm("Cuenta por cobrar");

for (const [name, path, open] of [
  ["Agregar cliente", "/contacts", /^Agregar cliente/],
  ["Agregar tarea", "/tareas", /^Agregar tarea/],
  ["Crear cotización", "/quotes", /^Crear cotización/],
  ["Agregar proveedor", "/suppliers", /^Agregar proveedor/],
  ["Agregar sucursal", "/branches", /^Agregar sucursal/],
  ["Agregar proyecto", "/projects", /^Agregar proyecto/],
  ["Agregar oferta", "/ofertas", /^Agregar oferta/],
]) {
  await visit(path);
  await options();
  const button = page.locator("main").getByRole("button", { name: open }).first();
  await button.waitFor();
  if (await button.isDisabled()) { console.log(`  · ${name}: sin datos para abrirlo`); continue; }
  await button.click();
  // Un toque antes de que la pantalla termine de cargar se pierde: se repite una vez y se avisa.
  const opened = await page.locator(".sheet-overlay").waitFor({ timeout: 5000 }).then(() => true, () => false);
  if (!opened) { console.log(`  · ${name}: el primer toque llegó antes de cargar`); await button.click(); }
  await checkForm(name);
  await walkForm(name, page.locator('.sheet-overlay').locator('input[type="text"], input[type="tel"], input:not([type]), textarea').locator("visible=true").first());
}
// El ✓ del teclado del iPhone quita el foco sin tocar la página ni mandar tecla.
await visit("/contacts");
await options();
await page.locator("main").getByRole("button", { name: /^Agregar cliente/ }).first().click();
const typedFields = page.locator(".sheet-overlay").locator('input[type="text"], input[type="tel"], input:not([type])').locator("visible=true");
await typedFields.first().tap();
await guide.waitFor();
await page.waitForTimeout(900);
const checkmark = async () => { const before = await page.evaluate(() => { const field = document.activeElement; field.blur(); return field.id; }); await page.waitForTimeout(500); return [before, await page.evaluate(() => document.activeElement.id || document.activeElement.tagName)]; };
const [from, to] = await checkmark();
ok("el ✓ del teclado pasa al siguiente campo", from !== to && to !== "BODY" && await guide.isVisible(), JSON.stringify([from, to]));
await page.waitForTimeout(700);
await page.getByRole("button", { name: "Listo" }).tap();
await page.waitForTimeout(400);
ok("«Listo» sí cierra el llenado", (await guide.count()) === 0);
await visit("/catalog");
await options();
await page.getByRole("button", { name: /^agregar propiedad/i }).first().click();
await page.locator("[data-register-option=manual]").click();
await walkForm("Agregar propiedad", page.locator(".sheet-overlay input").locator("visible=true").first());
await visit("/catalog");
await options();
const pills = [page.getByRole("link", { name: "Limpiar fotos" }), page.getByRole("button", { name: "Compartir inventario" }), page.getByRole("button", { name: "Importar", exact: true })];
for (const width of [360, 390, 430]) {
  await page.setViewportSize({ width, height: 700 });
  const row = [];
  for (const pill of pills) if (await pill.isVisible()) row.push(await pill.evaluate((node) => ({ y: node.getBoundingClientRect().top, right: node.getBoundingClientRect().right, height: node.offsetHeight, cut: node.scrollWidth > node.clientWidth + 1 })));
  ok(`inventario a ${width} px: sus botones caben en un renglón`, row.length > 0 && row.every((pill) => pill.y === row[0].y && pill.right <= width - 16 && pill.height >= 44 && !pill.cut), JSON.stringify(row));
}
await page.setViewportSize({ width: 390, height: 700 });
await shot("inventario-botones");
await page.locator("main [data-phone-toggle]:visible").first().tap();
const download = page.getByRole("button", { name: /elegir archivo/ }).first();
if (await download.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
  await download.click();
  const cutItems = await page.getByRole("menuitem").evaluateAll((items) => items.filter((item) => {
    const box = item.getBoundingClientRect();
    return [box.left + 4, box.right - 4].some((x) => !item.contains(document.elementFromPoint(x, box.top + box.height / 2)));
  }).map((item) => item.textContent));
  ok("el menú de descarga del inventario se ve completo", cutItems.length === 0, cutItems.join(" | "));
  await shot("inventario-descarga");
} else console.log("  · Sin propiedades para abrir el menú de descarga");
await visit("/settings/agent");
await walkForm("Agente IA", page.locator("[data-guided] :is(input[type=text], input:not([type]), textarea)").locator("visible=true").first());
await visit("/settings/business");
await walkForm("Configuración del negocio", page.locator("[data-guided] input").locator("visible=true").first());

console.log("== Solo el buscador a la vista ==");
await api(`/api/contacts`, "POST", { name: `Cliente móvil ${run}`, phone: `5266${String(Date.now()).slice(-8)}` }).catch(() => null);
// Pedido del dueño: aquí no hay «Opciones» y sus botones quedan siempre a la vista.
const PLAIN = {
  "/pipeline": ['[aria-label="Más opciones del pipeline"]', ':text("oportunidad")', ':text("resultado")', '[aria-label="Etapas del pipeline"]'],
  "/contacts": ['[title="Importar"]', '[title="Exportar"]', ':text("resultado")'],
  "/suppliers": ["[data-category-filter]", 'label:has-text("Mostrar archivados")', ':text("resultado")'],
  "/prospectos": ['[title="Importar"]', '[title="Exportar"]', ':text("resultado")'],
};
// El calendario se queda con su buscador: sin «Opciones» ni nada desplegable.
await visit("/bookings");
await page.locator("[data-month-mini]").waitFor();
ok("/bookings: solo el buscador, sin «Opciones»", (await page.locator("main [data-phone-toggle]").count()) === 0 && await page.getByLabel(/Buscar cita/).isVisible());
await shot("limpio-bookings");
const LONE = new Set(["/hojas", "/tareas", "/recordatorios", "/ofertas", "/expedientes", "/modulo-insumos", "/volantes", "/branches", "/publicaciones"]);
for (const [path, search] of [
  ["/catalog", true], ["/contacts", true], ["/prospectos", true], ["/projects", true], ["/tareas", true], ["/quotes", true], ["/ofertas", true],
  ["/suppliers", true], ["/expedientes", true], ["/pipeline", true], ["/inbox", true], ["/modulo-insumos", true],
  ["/volantes", false], ["/hojas", false], ["/recordatorios", false], ["/publicaciones", false], ["/dashboard", false], ["/balance", true], ["/branches", false], ["/broadcasts", true],
]) {
  await visit(path);
  let cut = await cutPlaceholders("main");
  // El texto corto llega cuando la pantalla ya sabe que es un teléfono.
  for (let i = 0; cut.length && i < 10; i++) { await page.waitForTimeout(300); cut = await cutPlaceholders("main"); }
  ok(`${path}: el texto del buscador cabe completo`, cut.length === 0, cut.join(" | "));
  const toggle = page.locator("main [data-phone-toggle]:visible");
  if (LONE.has(path)) {
    const button = page.locator("main header button").first();
    await button.waitFor();
    const box = await button.boundingBox();
    ok(`${path}: su único botón está arriba, sin «Opciones»`, !(await toggle.first().isVisible()) && box.y < 130 && box.x > 100 && box.x + box.width <= 390 && box.height >= 40, JSON.stringify(box));
    await shot(`limpio${path.replaceAll("/", "-")}`);
    continue;
  }
  if (PLAIN[path]) {
    const parts = PLAIN[path].map((selector) => page.locator(`main ${selector}`).locator("visible=true").first());
    const shown = await Promise.all(parts.map((part) => part.waitFor({ timeout: 8000 }).then(() => true, () => false)));
    const row = await page.locator("main header [data-add]").locator("visible=true").first().boundingBox();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    ok(`${path}: todo a la vista y sin «Opciones»`, shown.every(Boolean) && (await toggle.count()) === 0 && row.x + row.width <= 390 && !wide, JSON.stringify({ shown, row }));
    await shot(`limpio${path.replaceAll("/", "-")}`);
    continue;
  }
  await toggle.first().waitFor();
  const field = page.locator('main input[placeholder^="Buscar"]').first();
  if (search) await field.waitFor();
  await page.waitForTimeout(300);
  // «Agregar» vive en el mismo grupo que las acciones guardadas, pero siempre se ve.
  const extras = page.locator("[data-phone-extra]:not(:has(> [data-add])), [data-phone-extra]:has(> [data-add]) > :not([data-add])").locator("visible=true");
  const stowed = await extras.count();
  await shot(`limpio${path.replaceAll("/", "-")}`);
  const top = search ? (await field.boundingBox())?.y ?? 9999 : 0;
  await toggle.first().tap();
  await page.waitForTimeout(100);
  const shown = await extras.count();
  await shot(`opciones${path.replaceAll("/", "-")}`);
  await toggle.first().tap();
  ok(`${path}: todo guardado y todo alcanzable`, stowed === 0 && shown > 0 && (await extras.count()) === 0 && top < 260, JSON.stringify({ stowed, shown, top }));
}

console.log("== Módulos por dispositivo ==");
const { preferences } = await api("/api/settings/modules");
await api("/api/settings/modules", "PATCH", { ...preferences, devices: { "/quotes": "mobile", "/suppliers": "desktop" } });
const menuShows = async (own, href) => own.locator(`aside nav a[href="${href}"]`).isVisible();
await visit("/tareas");
// Recién cargada, la pantalla puede ignorar el primer toque: se repite hasta que abre.
const mine = page.locator('aside nav a[href="/tareas"]');
for (let tries = 0; tries < 20 && !(await mine.isVisible()); tries++) {
  await page.getByRole("button", { name: "Abrir menú de navegación" }).click({ timeout: 1000 }).catch(() => undefined);
  await page.waitForTimeout(400);
}
await mine.waitFor();
ok("el celular enseña lo suyo y esconde lo de escritorio", (await menuShows(page, "/quotes")) && !(await menuShows(page, "/suppliers")));
await page.keyboard.press("Escape");
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: await context.storageState() });
const wide = await desktop.newPage();
await wide.goto(`${BASE}/tareas`, { waitUntil: "domcontentloaded" });
await wide.locator('aside nav a[href="/tareas"]').waitFor();
ok("el escritorio, al revés", !(await menuShows(wide, "/quotes")) && (await menuShows(wide, "/suppliers")));
await wide.getByRole("button", { name: "Agregar tarea" }).first().waitFor();
ok("en escritorio no hay botón de opciones y todo sigue a la vista", !(await wide.locator("[data-phone-toggle]:visible").first().isVisible()) && (await wide.getByRole("button", { name: "Agregar tarea" }).first().isVisible()));
await wide.goto(`${BASE}/settings/modules`, { waitUntil: "domcontentloaded" });
const device = wide.getByLabel("Dispositivo de Proveedores");
await wide.waitForFunction(() => document.querySelector('[aria-label="Dispositivo de Proveedores"]')?.value === "desktop");
await device.selectOption("mobile");
if (SHOTS) await device.evaluate((el) => el.scrollIntoView({ block: "center" })).then(() => wide.screenshot({ path: `${SHOTS}/modulos.png` }));
await wide.getByRole("button", { name: "Guardar cambios" }).click();
await wide.getByText("Configuración guardada.").waitFor();
ok("se guarda desde Ajustes", (await api("/api/settings/modules")).preferences.devices["/suppliers"] === "mobile");
await api("/api/settings/modules", "PATCH", { ...preferences, devices: {} });
await desktop.close();

console.log("== Ninguna pantalla se mueve de lado ==");
const routes = [
  "/dashboard", "/inbox", "/pipeline", "/contacts", "/prospectos", "/quotes", "/catalog", "/volantes", "/hojas", "/balance", "/tareas", "/recordatorios", "/publicaciones", "/projects",
  "/expedientes", "/contratos", "/suppliers", "/bookings", "/lab", "/inteligencia", "/inicio", "/segmentos", "/branches",
  "/broadcasts", "/modulo-insumos", "/commercial", "/cuenta", "/settings/business", "/settings/agent", "/settings/roles",
  "/settings/monitoreo-web", "/settings/performance", "/settings/ficha", "/settings/pipelines",
];
const sweep = async (own) => {
  for (let route; (route = routes.shift()); ) {
    await own.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded" });
    await own.locator("main").first().waitFor();
    await own.waitForTimeout(1200);
    // Se intenta mover de verdad cada contenedor vertical, y se busca contenido
    // que quede fuera sin forma de alcanzarlo.
    const result = await own.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const moved = [document.scrollingElement, ...document.querySelectorAll("main, main *")].filter((el) => {
        if (!/auto|scroll/.test(getComputedStyle(el).overflowY) && el !== document.scrollingElement) return false;
        if (el.clientHeight < 300 || !/auto|scroll/.test(getComputedStyle(el).overflowX)) return false;
        // Las rejillas y tablas con recorrido lateral propio lo declaran.
        if (el.classList.contains("overflow-x-auto") && el.tagName !== "MAIN") return false;
        return el.scrollWidth > el.clientWidth + 1;
      });
      const cut = [...document.querySelectorAll("main button, main a, main input, main select, main h1, main h2")].filter((el) => {
        const box = el.getBoundingClientRect();
        if (!box.width || box.right <= width + 1) return false;
        for (let parent = el.parentElement; parent; parent = parent.parentElement) {
          if (/auto|scroll/.test(getComputedStyle(parent).overflowX) && parent.scrollWidth > parent.clientWidth + 1) return false;
        }
        return true;
      });
      return { moved: moved.map((el) => String(el.className).slice(0, 60)), cut: cut.map((el) => (el.textContent || el.tagName).trim().slice(0, 30)) };
    });
    ok(route, result.moved.length === 0 && result.cut.length === 0, JSON.stringify(result));
  }
};
await Promise.all([sweep(page), sweep(await context.newPage()), sweep(await context.newPage())]);

ok("sin errores de JavaScript", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
console.log(failures === 0 ? "\n✅ Móvil: todo verde." : `\n❌ Móvil: ${failures} fallo(s).`);
process.exit(failures === 0 ? 0 : 1);

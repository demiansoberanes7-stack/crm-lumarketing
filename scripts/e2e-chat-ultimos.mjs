/**
 * E2E del hilo de la Bandeja: siempre se ven los últimos mensajes, al abrir la
 * conversación, al cargar sus fotos y al salir el teclado del iPhone.
 *
 * Uso: APP_BASE_URL=http://localhost:3101 node scripts/e2e-chat-ultimos.mjs
 * Requiere la app viva con WA_MOCK_ENABLED=true y META_GRAPH_BASE_URL → wa-mock.
 * SHOTS=<carpeta> guarda capturas.
 *
 * Chromium no abre teclado: se simula lo que Safari informa (el viewport visual
 * encoge y se desplaza). No sustituye probarlo en un iPhone.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!new Set(["localhost", "127.0.0.1", "::1"]).has(new URL(BASE).hostname)) {
  throw new Error("e2e-chat-ultimos solo puede ejecutarse contra localhost");
}
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const ok = (name, cond, extra = "") => {
  if (!cond) failures++;
  console.log(`  ${cond ? "✓" : "✗"} ${name}${!cond && extra ? ` — ${extra}` : ""}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}
);
const PHONE = { viewport: { width: 390, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const context = await browser.newContext({ serviceWorkers: "block", ...PHONE });
context.setDefaultTimeout(30_000);
context.setDefaultNavigationTimeout(90_000);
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

console.log("== Datos ==");
const PN = "PN-E2E-1";
await api("/api/agent/profile", "PUT", { enabled: false });
await api("/api/settings/whatsapp", "PUT", { wabaId: "WABA-E2E", phoneNumberId: PN, token: "tok-e2e" });
const run = Date.now().toString(36);
const digits = String(Date.now()).slice(-8);
const people = {
  corto: { from: `52155${digits}`, name: `Corto ${run}` },
  largo: { from: `52156${digits}`, name: `Largo ${run}` },
  fotos: { from: `52157${digits}`, name: `Fotos ${run}` },
};
const since = Math.floor(Date.now() / 1000) - 3600;
let sent = 0;
const inbound = (who, extra) => api("/api/dev/wa-mock/inbound", "POST", {
  phoneNumberId: PN, ...who, waMessageId: `wamid.ultimos.${run}.${++sent}`, timestamp: since + sent, ...extra,
});
/** Los webhooks se procesan en cola: se espera el resultado, no un tiempo fijo. */
const conversationOf = async (who, count) => {
  for (let i = 0; i < 60; i++) {
    const { conversations } = await api("/api/conversations");
    const match = conversations.find((item) => item.contact.name === who.name);
    if (match) {
      const { messages } = await api(`/api/conversations/${match.id}/messages`);
      if (messages.length >= count && messages.every((m) => !m.media || m.media.fetchStatus === "available")) return match;
    }
    await sleep(500);
  }
  throw new Error(`No llegaron los mensajes de ${who.name}`);
};
const [corto, largo, fotos] = await Promise.all([
  (async () => {
    for (const text of ["Hola", "Quiero informes", "Último del corto"]) await inbound(people.corto, { text });
    return conversationOf(people.corto, 3);
  })(),
  (async () => {
    for (let i = 1; i <= 20; i++) await inbound(people.largo, { text: i === 20 ? "Último del largo" : `Mensaje número ${i} de la plática` });
    return conversationOf(people.largo, 20);
  })(),
  (async () => {
    for (let i = 1; i <= 8; i++) await inbound(people.fotos, { text: `Texto ${i} antes de las fotos` });
    for (let i = 1; i <= 3; i++) await inbound(people.fotos, { type: "image", mediaId: `media-foto-${run}-${i}`, mimeType: "image/jpeg" });
    return conversationOf(people.fotos, 11);
  })(),
]);

/** Las fotos del mock no son imágenes reales: se entregan aquí, y tarde. */
const servePhotos = (ctx) => ctx.route(/\/api\/media\//, async (route) => {
  await sleep(700);
  await route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#7aa2c8"/></svg>',
  });
});
await servePhotos(context);

const errors = [];
const watch = (page) => page.on("pageerror", (error) => errors.push(error.message));
const thread = (page) => page.locator("[data-message-thread]");
const open = async (page, conversation, last) => {
  await page.goto(`${BASE}/inbox?contact=${conversation.contact.id}`, { waitUntil: "domcontentloaded" });
  if (last) await thread(page).getByText(last).waitFor();
  else await thread(page).locator("img").last().waitFor({ state: "attached" });
};
/** Dónde quedó el último mensaje respecto a lo que la persona alcanza a ver. */
const measure = (page) => page.evaluate(() => {
  const box = document.querySelector("[data-message-thread]");
  const view = window.visualViewport;
  const rows = box.querySelectorAll(".shadow-sm.rounded-\\[14px\\]");
  const last = rows[rows.length - 1].getBoundingClientRect();
  const field = document.querySelector("[data-chat-open] textarea").getBoundingClientRect();
  const header = document.querySelector("[data-chat-open] header").getBoundingClientRect();
  return {
    fromBottom: Math.round(box.scrollHeight - box.scrollTop - box.clientHeight),
    gap: Math.round(box.getBoundingClientRect().bottom - last.bottom),
    lastVisible: last.top >= view.offsetTop - 1 && last.bottom <= view.offsetTop + view.height + 1,
    fieldVisible: field.top >= view.offsetTop - 1 && field.bottom <= view.offsetTop + view.height + 1,
    headerVisible: header.top >= view.offsetTop - 1,
  };
});
const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);

const phone = await context.newPage();
watch(phone);
const desk = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 }, storageState: await context.storageState() });
desk.setDefaultTimeout(30_000);
desk.setDefaultNavigationTimeout(90_000);
await servePhotos(desk);
const computer = await desk.newPage();
watch(computer);

console.log("== Abrir la conversación ==");
await Promise.all([["celular", phone], ["computadora", computer]].map(async ([device, page]) => {
  await open(page, corto, "Último del corto");
  await sleep(300);
  let state = await measure(page);
  ok(`${device}, plática corta: el último mensaje queda junto al campo de escribir`, state.lastVisible && state.gap <= 30, JSON.stringify(state));
  await shot(page, `corto-${device}`);
  await open(page, largo, "Último del largo");
  await sleep(300);
  state = await measure(page);
  ok(`${device}, plática larga: abre en el último mensaje`, state.lastVisible && state.fromBottom <= 1, JSON.stringify(state));
  await open(page, fotos);
  await page.waitForFunction(() => {
    const all = [...document.querySelectorAll("[data-message-thread] img")];
    return all.length === 3 && all.at(-1).naturalHeight > 0;
  });
  await sleep(1200);
  state = await measure(page);
  ok(`${device}, con fotos que tardan: termina en la última`, state.fromBottom <= 1, JSON.stringify(state));
  await shot(page, `fotos-${device}`);
}));

console.log("== Leer lo de antes ==");
await open(computer, largo, "Último del largo");
await thread(computer).hover();
await computer.mouse.wheel(0, -500);
await sleep(300);
const reading = await measure(computer);
await thread(computer).locator("> * > *").first().evaluate((el) => {
  const extra = document.createElement("div");
  extra.style.height = "200px";
  el.append(extra);
});
await sleep(300);
const after = await measure(computer);
ok("si subió a leer, algo que carga no lo baja", reading.fromBottom > 300 && after.fromBottom >= reading.fromBottom, JSON.stringify({ reading, after }));
await open(computer, largo, "Último del largo");
await thread(computer).hover();
await computer.mouse.wheel(0, -500);
await sleep(300);
await inbound(people.largo, { text: `Recién llegado ${run}` });
await thread(computer).getByText(`Recién llegado ${run}`).waitFor();
await sleep(300);
const arrived = await measure(computer);
ok("un mensaje nuevo se muestra al llegar", arrived.lastVisible && arrived.fromBottom <= 1, JSON.stringify(arrived));

console.log("== Teclado del iPhone ==");
/**
 * Lo que se vio en la grabación: al tocar el campo, Safari sube la página
 * (`offsetTop`) y el viewport visual encoge. `inner` = si `innerHeight` también
 * encoge; `late` = las medidas buenas llegan después del último aviso.
 */
const keyboard = (page, { inner, late }) => page.evaluate(({ inner, late }) => {
  const view = window.visualViewport;
  const apply = () => {
    Object.defineProperty(view, "height", { configurable: true, get: () => 400 });
    Object.defineProperty(view, "offsetTop", { configurable: true, get: () => 250 });
    if (inner) Object.defineProperty(window, "innerHeight", { configurable: true, get: () => 400 });
  };
  if (late) { view.dispatchEvent(new Event("resize")); setTimeout(apply, 350); }
  else { apply(); view.dispatchEvent(new Event("resize")); }
}, { inner, late });
const cases = [
  ["Safari avisa a tiempo", { inner: false, late: false }],
  ["la ventana informa el mismo alto que lo visible", { inner: true, late: false }],
  ["las medidas llegan después del aviso", { inner: false, late: true }],
];
for (const [name, options] of cases) {
  for (const [chat, conversation, last] of [["corta", corto, "Último del corto"], ["larga", largo, `Recién llegado ${run}`]]) {
    await open(phone, conversation, last);
    await phone.locator("[data-chat-open] textarea").tap();
    await keyboard(phone, options);
    await sleep(900);
    const state = await measure(phone);
    ok(`${name}, plática ${chat}: se ven nombre, último mensaje y campo`, state.lastVisible && state.fieldVisible && state.headerVisible, JSON.stringify(state));
  }
}
await phone.evaluate(() => {
  delete window.visualViewport.height;
  delete window.visualViewport.offsetTop;
  document.activeElement.blur();
});
await sleep(900);
const closed = await phone.locator(".app-shell").evaluate((el) => ({ height: el.clientHeight, top: el.getBoundingClientRect().top }));
ok("al cerrar el teclado la pantalla vuelve a su lugar", closed.height === 700 && closed.top === 0, JSON.stringify(closed));

ok("sin errores en la página", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(failures ? `\n${failures} fallas` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

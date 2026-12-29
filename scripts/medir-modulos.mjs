/**
 * Mide qué tan rápido se siente cada módulo, como en un teléfono de gama media
 * con datos móviles: primera carga y paso de un módulo a otro desde el menú.
 * Solo contra localhost y con datos inventados. Uso:
 *   MEDIR_EMAIL=… MEDIR_PASSWORD=… node scripts/medir-modulos.mjs salida.json
 */
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo contra localhost");
const CPU = Number(process.env.MEDIR_CPU ?? 4);
const RED = { offline: false, latency: Number(process.env.MEDIR_LATENCIA ?? 60), downloadThroughput: 1_250_000, uploadThroughput: 600_000 };
const MODULES = (process.env.MEDIR_MODULOS ?? "/dashboard,/inbox,/pipeline,/prospectos,/contacts,/bookings,/tareas,/projects,/catalog,/quotes,/balance,/expedientes,/contratos,/suppliers,/branches,/modulo-insumos,/ofertas,/volantes,/broadcasts,/segmentos,/hojas,/notificaciones,/agent,/automations,/settings,/inicio").split(",");
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 800 }, serviceWorkers: "block", locale: "es-MX" });
await context.request.post("/api/auth/sign-in/email", { headers: { origin: BASE }, data: { email: process.env.MEDIR_EMAIL, password: process.env.MEDIR_PASSWORD } });
await context.addInitScript(() => {
  window.__m = { lcp: 0, cls: 0, long: 0, block: 0, inp: 0 };
  const watch = (type, use, extra = {}) => { try { new PerformanceObserver((list) => list.getEntries().forEach(use)).observe({ type, buffered: true, ...extra }); } catch { /* no disponible */ } };
  watch("largest-contentful-paint", (entry) => { window.__m.lcp = entry.startTime; window.__m.lcpEl = `${entry.element?.tagName ?? ""} ${(entry.url || entry.element?.textContent || "").slice(0, 60)}`; });
  watch("layout-shift", (entry) => { if (!entry.hadRecentInput) window.__m.cls += entry.value; });
  watch("longtask", (entry) => { window.__m.long += entry.duration; window.__m.block += Math.max(0, entry.duration - 50); });
  watch("event", (entry) => { if (entry.interactionId) window.__m.inp = Math.max(window.__m.inp, entry.duration); }, { durationThreshold: 16 });
});
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await cdp.send("Network.enable");
let requests = [];
const open = new Map();
const track = (request) => ({ url: request.url().replace(BASE, ""), start: Date.now() });
page.on("request", (request) => { if (/^https?:/.test(request.url())) open.set(request, track(request)); });
page.on("requestfailed", (request) => open.delete(request));
page.on("requestfinished", async (request) => {
  const item = open.get(request);
  open.delete(request);
  if (!item) return;
  const row = { ...item, ms: Date.now() - item.start, bytes: 0 };
  requests.push(row);
  row.bytes = (await request.sizes().catch(() => null))?.responseBodySize ?? 0;
});
/** Lo que se queda abierto (avisos en vivo) no cuenta como carga. */
const busy = (since) => [...open.values()].filter((item) => item.start >= since && !item.url.startsWith("/api/events")).length;
const LOADING = () => {
  const main = document.querySelector("main");
  return !main || main.querySelector('[aria-busy="true"], .animate-pulse, [data-loading]') !== null || /Cargando(?! más)/.test(main.innerText);
};
async function settle(started) {
  let ready = 0;
  while (Date.now() - started < 15_000) {
    const loading = await page.evaluate(LOADING).catch(() => true);
    if (loading || busy(started)) ready = 0;
    else { ready ||= Date.now(); if (Date.now() - ready > 350) return ready - started; }
    if (process.env.MEDIR_VER && Date.now() - started > 14_900) console.error([...open.values()], loading);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  return null;
}
await page.goto("/dashboard");
await settle(Date.now());
await cdp.send("Network.emulateNetworkConditions", RED);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
const report = { cpu: CPU, latencia: RED.latency, entradas: [], modulos: [] };

for (const path of ["/dashboard", "/inbox", "/contacts", "/catalog"]) {
  await cdp.send("Network.clearBrowserCache");
  requests = [];
  const started = Date.now();
  await page.goto(path, { waitUntil: "commit" });
  const ready = await settle(started);
  const vitals = await page.evaluate(() => { const nav = performance.getEntriesByType("navigation")[0]; const fcp = performance.getEntriesByName("first-contentful-paint")[0]; return { ...window.__m, ttfb: nav.responseStart, fcp: fcp?.startTime ?? 0 }; });
  const js = requests.filter((item) => /\.js/.test(item.url));
  report.entradas.push({ path, listo: ready, ttfb: vitals.ttfb, fcp: vitals.fcp, lcp: vitals.lcp, cls: vitals.cls, lcpElemento: vitals.lcpEl, bloqueo: vitals.block, js: js.reduce((sum, item) => sum + item.bytes, 0), peticiones: requests.length });
}
for (let round = 0; round < 2; round++) for (const path of MODULES) {
  const link = page.locator(`#menu-principal a[href="${path}"]`).first();
  const inMenu = (await link.count()) > 0;
  if (!inMenu) { if (round === 0) report.modulos.push({ path, sinMenu: true }); continue; }
  await link.scrollIntoViewIfNeeded();
  requests = [];
  await page.evaluate((path) => {
    window.__m.block = 0; window.__m.cls = 0; window.__first = 0;
    const main = document.querySelector("main");
    const from = performance.now();
    window.__watch?.disconnect();
    window.__watch = new MutationObserver(() => { window.__first ||= performance.now() - from; });
    window.__watch.observe(main, { childList: true, subtree: true });
    window.__tamano = [];
    const run = (window.__vuelta = (window.__vuelta ?? 0) + 1);
    // Cuánto hay dibujado en cada cuadro, ya en la pantalla nueva.
    const sample = () => {
      if (run !== window.__vuelta) return;
      const waiting = main.querySelector('[aria-busy="true"], .animate-pulse, [data-loading]') !== null || /Cargando(?! más)/.test(main.textContent);
      if (location.pathname === path && !waiting) window.__tamano.push([performance.now() - from, main.querySelectorAll("*").length]);
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, path);
  const started = Date.now();
  await link.evaluate((node) => node.click());
  await page.waitForURL((url) => url.pathname === path, { timeout: 20_000 }).catch(() => undefined);
  const ready = await settle(started);
  const { visible, first, block, cls, nodes } = await page.evaluate(() => ({ visible: window.__tamano.find(([, size]) => size >= document.querySelectorAll("main *").length / 2)?.[0] ?? null, first: window.__first, block: window.__m.block, cls: window.__m.cls, nodes: document.querySelectorAll("main *").length }));
  const api = requests.filter((item) => item.url.startsWith("/api/"));
  const row = { visible: Math.round(visible), listo: ready, respuesta: Math.round(first), bloqueo: Math.round(block), cls: Number(cls.toFixed(3)), nodos: nodes, js: requests.filter((item) => /\.js/.test(item.url)).reduce((sum, item) => sum + item.bytes, 0), apis: api.map((item) => `${item.url.split("?")[0]} ${item.ms}ms ${Math.round(item.bytes / 1024)}KB`) };
  if (round === 0) report.modulos.push({ path, primera: row });
  else Object.assign(report.modulos.find((item) => item.path === path), { regreso: row });
  process.stderr.write(`${round} ${path} ${ready}\n`);
}
await browser.close();
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(report, null, 1));
for (const item of report.entradas) console.log(`${item.path.padEnd(18)} listo ${item.listo} ms · TTFB ${Math.round(item.ttfb)} · FCP ${Math.round(item.fcp)} · LCP ${Math.round(item.lcp)} (${item.lcpElemento}) · CLS ${item.cls.toFixed(3)} · bloqueo ${Math.round(item.bloqueo)} · JS ${Math.round(item.js / 1024)} KB · ${item.peticiones} peticiones`);
for (const { path, sinMenu, primera, regreso } of report.modulos) console.log(sinMenu ? `${path} (no está en el menú)` : `${path.padEnd(18)} 1ª a la vista ${primera.visible}, completo ${primera.listo} ms (responde ${primera.respuesta}, bloqueo ${primera.bloqueo}, CLS ${primera.cls}, ${primera.nodos} nodos, JS ${Math.round(primera.js / 1024)} KB, ${primera.apis.length} APIs) · otra vez a la vista ${regreso?.visible}, completo ${regreso?.listo} ms (bloqueo ${regreso?.bloqueo})`);

/**
 * E2E de una caída: el CRM se satura (no contesta) o se cae (error del
 * servidor de enfrente) y la persona sigue viendo lo que ya tenía. Lo que
 * intenta guardar no se pierde ni aparenta estar guardado.
 *
 * Pone un intermediario propio delante de la app para provocar la caída, así que
 * corre contra el build de producción (`next start`) sin tocarlo. La app debe
 * arrancar con ALLOW_SIGNUP=true. SHOTS=<carpeta> guarda capturas.
 */
import { createServer, request as forward } from "node:http";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const APP = new URL(process.env.APP_BASE_URL ?? "http://localhost:3000");
if (!["localhost", "127.0.0.1", "::1"].includes(APP.hostname)) {
  throw new Error("e2e-caida solo puede ejecutarse contra localhost");
}
const PORT = Number(process.env.E2E_PROXY_PORT ?? 4020);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
async function until(predicate, timeout = 20_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

/** "bien" · "saturado" (acepta y no contesta) · "caído" (502) · "a medias" (guarda, pero la respuesta se pierde) */
let mode = "bien";
let writesReceived = 0;
const proxy = createServer((req, res) => {
  const write = !["GET", "HEAD"].includes(req.method);
  if (mode !== "bien" && write) writesReceived += 1;
  if (mode === "saturado") return;
  if (mode === "caído") {
    res.writeHead(502, { "content-type": "text/html" });
    return res.end("<h1>Bad gateway</h1>");
  }
  const upstream = forward({
    host: APP.hostname, port: APP.port, path: req.url, method: req.method,
    headers: {
      ...req.headers, host: APP.host,
      ...(req.headers.origin ? { origin: APP.origin } : {}),
      ...(req.headers.referer ? { referer: req.headers.referer.replace(BASE, APP.origin) } : {}),
    },
  }, (answer) => {
    if (mode === "a medias" && write) {
      answer.resume();
      mode = "caído";
      return res.destroy();
    }
    res.writeHead(answer.statusCode, answer.headers);
    answer.pipe(res);
  });
  upstream.on("error", () => res.destroy());
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
});
await new Promise((resolve, reject) => proxy.once("error", reject).listen(PORT, resolve));

const run = Date.now().toString(36);
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const api = async (path, method = "GET", data) => {
    const res = await context.request.fetch(APP.origin + path, { method, headers: { origin: APP.origin }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  await api("/api/auth/sign-up/email", "POST", { email: `caida-${run}@e2e.test`, password: "password-e2e-123", name: "Asesora Caída" });
  await api("/api/auth/organization", "POST", { name: `Caída ${run}` });
  const known = `Cliente Conocido ${run}`;
  const created = await api("/api/contacts", "POST", { name: known, phone: "6621234567" });
  check("hay un contacto de partida", created.status < 400, created);

  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = (name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
  const copies = () => page.evaluate(async () => {
    const cache = await caches.open("crm-copias-v1");
    return (await cache.keys()).map((key) => new URL(key.url)).map((url) => url.pathname + url.search);
  });
  const from = (path, init) => page.evaluate(async ([url, options]) => {
    const res = await fetch(url, options && { ...options, headers: { "content-type": "application/json" } });
    return { status: res.status, body: await res.json().catch(() => null) };
  }, [path, init]);
  const strip = page.locator("[data-device-cache]");

  console.log("== Uso normal ==");
  await page.goto(`${BASE}/prospectos`);
  await page.getByText(known).first().waitFor();
  check("la primera visita ya deja copia de la pantalla y sus datos", await until(async () => {
    const paths = await copies();
    return paths.includes("/prospectos") && paths.some((path) => path.startsWith("/api/contacts"));
  }), await copies());
  await page.locator('a[href="/pipeline"]').first().click();
  await page.waitForURL("**/pipeline");
  check("una pantalla abierta desde el menú también", await until(async () => (await copies()).includes("/pipeline")), await copies());
  await page.goto(`${BASE}/settings/team`);
  await page.waitForTimeout(3_000);
  check("Ajustes no deja copia", !(await copies()).some((path) => path.startsWith("/settings")), await copies());
  check("sin caída no se enseña ningún aviso", (await strip.count()) === 0);
  await page.goto(`${BASE}/prospectos`);
  await page.getByText(known).first().waitFor();

  console.log("== Saturado: acepta conexiones y no contesta ==");
  mode = "saturado";
  let started = Date.now();
  await page.reload();
  await page.getByText(known).first().waitFor();
  check("recargar enseña la copia en menos de 12 s", Date.now() - started < 12_000, Date.now() - started);
  started = Date.now();
  await page.locator('a[href="/pipeline"]').first().click();
  await page.waitForURL("**/pipeline", { waitUntil: "domcontentloaded" });
  check("y sale la copia, no un aviso", !(await page.getByText("Esta pantalla no está guardada").count()));
  check("ya detectada, cambiar de pantalla es rápido", Date.now() - started < 3_000, Date.now() - started);
  await page.goBack();
  await page.getByText(known).first().waitFor();
  check("los primeros 15 minutos no se anuncia la caída", (await strip.count()) === 0, await strip.allTextContents());
  await shot("durante-la-caida");

  console.log("== Guardar durante la caída ==");
  mode = "caído";
  writesReceived = 0;
  const unsaved = `Cliente Durante Caída ${run}`;
  const body = JSON.stringify({ name: unsaved, phone: "6627654321" });
  const refused = await from("/api/contacts", { method: "POST", body });
  check("responde que NO se guardó", refused.status === 503 && /no se guardó/i.test(refused.body?.error?.message ?? ""), refused);
  check("ni siquiera se envió al servidor", writesReceived === 0, writesReceived);
  await strip.getByText("Sin guardar: 1").waitFor();
  await from("/api/contacts", { method: "POST", body });
  await page.waitForTimeout(1_000);
  check("insistir no lo duplica en la lista", await strip.getByText("Sin guardar: 1").isVisible());
  const removed = await from(`/api/contacts/${created.json?.contact?.id ?? created.json?.id ?? "x"}`, { method: "DELETE" });
  check("un borrado avisa que no se hizo y no queda pendiente", removed.status === 503 && await strip.getByText("Sin guardar: 1").isVisible(), removed);
  await from("/api/settings/ai", { method: "PUT", body: JSON.stringify({ apiKey: "sk-secreta" }) });
  await strip.getByText("Ver", { exact: true }).click();
  check("se reconoce lo que se escribió", await strip.getByText(unsaved).isVisible());
  check("mientras siga caído no se puede enviar", await strip.getByRole("button", { name: "Enviar ahora" }).isDisabled());
  await shot("sin-guardar");
  await page.reload();
  await strip.getByText("Sin guardar: 1").waitFor();
  check("sobrevive a recargar la página", true);

  await page.goto(`${BASE}/quotes`);
  check("una pantalla nunca abierta lo explica", await page.getByText("Esta pantalla no está guardada aquí").isVisible());
  await shot("pantalla-sin-copia");

  console.log("== Más de 15 minutos ==");
  await page.goto(`${BASE}/prospectos`);
  await page.getByText(known).first().waitFor();
  const later = await context.newPage();
  await later.clock.install({ time: Date.now() + 16 * 60_000 });
  await later.goto(`${BASE}/prospectos`);
  await later.getByText("el CRM no responde. Ves lo que").waitFor();
  check("a los 16 minutos siguen los datos y se dice desde cuándo", await until(() => later.getByText(known).first().isVisible()));
  if (SHOTS) await later.screenshot({ path: `${SHOTS}/mas-de-15-minutos.png` });
  await later.close();

  console.log("== Vuelve ==");
  mode = "bien";
  await page.getByText("Hay información más reciente.").waitFor({ timeout: 40_000 });
  check("al volver ofrece actualizar", true);
  await strip.getByText("Ver", { exact: true }).click();
  const list = async (name) => ((await api("/api/contacts?limit=200")).json?.contacts ?? []).filter((c) => c.name === name).length;
  check("nada se envió por su cuenta", (await list(unsaved)) === 0);
  await strip.getByRole("button", { name: "Enviar ahora" }).click();
  await strip.getByText("Sin guardar").waitFor({ state: "detached" });
  check("al pedirlo se guarda una sola vez", (await list(unsaved)) === 1, await list(unsaved));

  console.log("== Se cae a medio guardar ==");
  const halfway = `Cliente A Medias ${run}`;
  mode = "a medias";
  const lost = await from("/api/contacts", { method: "POST", body: JSON.stringify({ name: halfway, phone: "6620001111" }) });
  check("tampoco se da por guardado", lost.status === 503, lost);
  await strip.getByText("Ver", { exact: true }).click();
  check("avisa que quizá sí se guardó", await strip.getByText("Revisa que no esté ya").isVisible());
  await strip.getByRole("button", { name: "Descartar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Descartar cambio" }).click();
  await strip.getByText("Sin guardar").waitFor({ state: "detached" });
  mode = "bien";
  check("se puede descartar", true);
  check("y en efecto el servidor lo tenía", (await list(halfway)) === 1);
  await until(async () => (await page.evaluate(() => fetch("/api/contacts?limit=1").then((r) => r.status))) === 200);

  console.log("== Archivos ==");
  mode = "caído";
  const upload = () => page.evaluate(async () => {
    const form = new FormData();
    form.set("file", new File([new Uint8Array(200_000).fill(7)], "nota.ogg", { type: "audio/ogg" }));
    return (await fetch("/api/conversations/cv_prueba/messages/media", { method: "POST", body: form })).status;
  });
  await upload();
  await upload();
  await strip.getByText("Sin guardar: 1").waitFor();
  check("un archivo queda guardado una vez aunque se insista", true);
  mode = "bien";

  console.log("== Privacidad ==");
  check("la copia existe antes de salir", (await copies()).length > 0);
  await page.goto(`${BASE}/prospectos`);
  await page.getByText(known).first().waitFor();
  await context.request.post(`${APP.origin}/api/auth/sign-out`, { headers: { origin: APP.origin }, data: {} });
  await from("/api/contacts");
  check("sin sesión se borran las copias", await until(async () => (await copies()).length === 0), await copies());
  check("sin errores de JavaScript", errors.length === 0, errors);
} catch (error) {
  failures += 1;
  console.error(error);
} finally {
  await browser.close();
  proxy.closeAllConnections();
  proxy.close();
}
console.log(failures ? `\n${failures} comprobaciones fallaron` : "\nTodo bien");
process.exit(failures ? 1 : 0);

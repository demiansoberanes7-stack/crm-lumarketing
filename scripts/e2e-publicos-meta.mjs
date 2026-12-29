/**
 * E2E de los públicos de Meta: el permiso opcional en la página pública, crear el
 * público desde Ajustes → Marketing, quién viaja y cómo, retirar el permiso, Meta
 * caído, segmento borrado y otro negocio. Contra `next build` + `next start`.
 * Trae su propio Graph: la app arranca con META_GRAPH_BASE_URL=http://127.0.0.1:4010.
 */
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("e2e-publicos-meta solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const digits = String(Date.now()).slice(-6);
const phone = (n) => `664${n}${digits}`;
const sha = (value) => createHash("sha256").update(value).digest("hex");
const hashed = (n) => sha(`52${phone(n)}`);

// ── Graph de mentira: guarda el público como lo haría Meta ──
let mode = "ok"; // terms | down | lost (lo recibe, pero no contesta)
const audiences = new Map();
const wire = [];
const graph = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const reply = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const path = new URL(req.url, "http://graph").pathname.replace(/^\/v\d+\.\d+\//, "");
    if (mode === "down") return reply(503, { error: { message: "Service unavailable", code: 2 } });
    if (path.endsWith("/customaudiences") && req.method === "POST") {
      wire.push(raw);
      if (mode === "terms") return reply(400, { error: { message: "Custom Audience Terms not accepted", code: 200 } });
      const id = `9${audiences.size + 1}`;
      audiences.set(id, { ...JSON.parse(raw), people: new Set() });
      return reply(200, { id });
    }
    const audience = audiences.get(path.split("/")[0]);
    if (audience && path.endsWith("/users")) {
      wire.push(raw);
      const { payload } = JSON.parse(raw);
      if (payload.schema.join() !== "PHONE,EMAIL") return reply(400, { error: { message: "schema", code: 100 } });
      for (const row of payload.data) audience.people[req.method === "DELETE" ? "delete" : "add"](row.join("|"));
      if (mode === "lost") return reply(502, { error: { message: "Bad gateway", code: 2 } });
      return reply(200, { num_received: payload.data.length, num_invalid_entries: 0 });
    }
    if (audience && req.method === "DELETE") { audiences.delete(path); return reply(200, { success: true }); }
    return reply(200, { id: path, name: "Cuenta de prueba", account_status: 1, currency: "MXN", data: [] });
  });
});
await new Promise((resolve, reject) => graph.once("error", reject).listen(Number(process.env.E2E_GRAPH_PORT ?? 4010), "127.0.0.1", resolve));

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const session = async () => {
    const context = await browser.newContext({ serviceWorkers: "block", locale: "es-MX", viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    context.setDefaultTimeout(20_000);
    const api = async (path, method = "GET", data) => {
      const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, data });
      return { status: res.status(), json: await res.json().catch(() => null) };
    };
    const must = async (...args) => {
      const res = await api(...args);
      if (res.status >= 400) throw new Error(`${args[1] ?? "GET"} ${args[0]}: ${res.status} ${JSON.stringify(res.json)}`);
      return res.json;
    };
    return { context, api, must };
  };
  const business = async (name) => {
    const who = await session();
    await who.must("/api/auth/sign-up/email", "POST", { email: `${name}-${run}@e2e.test`, password: "password-e2e-123", name });
    await who.must("/api/auth/organization", "POST", { name: `${name} ${run}` });
    return who;
  };
  const url = "/api/settings/meta-audiences";
  const owner = await business("publicos");
  const landing = (await owner.must("/api/catalog/landing", "PATCH", { enabled: true })).path;
  const setPage = async (values) => {
    const { config } = await owner.must("/api/settings/reparto");
    await owner.must("/api/settings/reparto", "PUT", { config: { ...config, page: { ...config.page, ...values } }, before: config.advisors });
  };
  await setPage({ enabled: true });

  // ── La casilla: apagada no existe; encendida sale sin marcar ──
  const visit = await session();
  const web = await visit.context.newPage();
  const box = web.getByRole("checkbox", { name: /mostrarme sus anuncios/ });
  const ask = (n, extra = {}) => visit.must(`/api/public${landing}/asesor`, "POST", {
    requestId: crypto.randomUUID(), name: `Persona${n} ${run}`, phone: phone(n), consent: true,
    answers: { operacion: "Comprar", tipo: "Casa", presupuesto: "2500000", zona: "Playas", plazo: "Este mes" }, ...extra,
  });
  await web.goto(`${BASE}${landing}/asesor`);
  await web.getByRole("heading", { name: "Te atiende un asesor" }).waitFor();
  check("apagada, la página no pregunta por anuncios", (await box.count()) === 0);
  await ask(1, { adsConsent: true });
  await setPage({ adsConsent: true });
  await web.reload();
  check("encendida, sale sin marcar", (await box.isVisible()) && !(await box.isChecked()));
  if (SHOTS) await web.screenshot({ path: `${SHOTS}/permiso-anuncios.png`, fullPage: true });
  await ask(2);
  await ask(3, { adsConsent: true });
  await ask(4, { adsConsent: true });
  const consents = async () => owner.must("/api/settings/consents");
  const allowed = (await consents()).consents.filter((row) => row.adsConsent).map((row) => row.name.split(" ")[0]).sort();
  check("solo cuenta quien la marcó estando encendida", allowed.join() === "Persona3,Persona4", allowed);
  const idOf = async (n) => (await consents()).consents.find((row) => row.name.startsWith(`Persona${n} `)).id;

  const { segment } = await owner.must("/api/segments/saved", "PUT", { name: "Compran", entity: "contacts", match: "all", rules: [{ id: "a", field: "operacion", operator: "equals", value: "Comprar" }] });
  const page = await owner.context.newPage();
  const card = page.getByRole("region", { name: "Públicos de Meta" });
  await page.goto(`${BASE}/settings/marketing`);
  check("sin Meta Ads explica qué falta", await card.getByText("Primero guarda el token").waitFor({ timeout: 30_000 }).then(() => true, () => false));
  check("sin token el servidor tampoco crea", (await owner.api(url, "POST", { segmentId: segment.id })).status === 409);
  await owner.must("/api/integrations/meta_ads", "POST", { adAccountId: "act_1", accessToken: "token-de-prueba-9876" });

  // ── Crear el público ──
  mode = "terms";
  const refused = await owner.api(url, "POST", { segmentId: segment.id });
  check("si Meta no lo acepta dice qué revisar y no guarda nada", refused.status === 502 && /condiciones de públicos/.test(refused.json.error.message) && (await owner.must(url)).audiences.length === 0, refused);
  mode = "ok";
  await page.reload();
  await card.getByLabel("Segmento").selectOption({ label: "Compran" });
  check("dice cuántos dieron permiso", await card.getByText("2 de 4 personas dieron permiso para anuncios.").isVisible());
  await card.getByRole("button", { name: "Crear público en Meta" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Mandar a Meta" }).click();
  await card.getByText("Personas enviadas").waitFor();
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/publicos-meta.png` });
  const inMeta = () => [...([...audiences.values()][0]?.people ?? [])].map((row) => row.split("|")[0]).sort().join();
  const are = (...people) => inMeta() === people.map(hashed).sort().join();
  check("a Meta llegan solo los dos con permiso", are(3, 4), inMeta());
  const sentText = wire.join("\n");
  check("no viaja ningún dato legible", !["Persona", digits, "2500000", "Playas"].some((secret) => sentText.includes(secret)), sentText);
  const view = JSON.stringify(await owner.must(url));
  check("al navegador no van ni el token ni las huellas", !view.includes("token-de") && !view.includes(hashed(3)), view);
  check("no se repite el público del mismo segmento", (await owner.api(url, "POST", { segmentId: segment.id })).status === 409);
  const calls = wire.length;
  await owner.must(url, "PUT");
  check("actualizar sin cambios no manda nada", wire.length === calls, wire.slice(calls));

  // ── Dar y retirar el permiso ──
  const consent = async (n, granted, extra = {}) => owner.api("/api/settings/consents", "POST", { contactId: await idOf(n), granted, consent: "anuncios_meta", ...(granted ? { source: "Lo aceptó por teléfono" } : {}), ...extra });
  check("registrarlo a mano lo suma", (await consent(1, true)).status < 300 && (await owner.must(url, "PUT")).audiences[0].sent === 3 && are(1, 3, 4), inMeta());
  check("no toca el permiso de WhatsApp", !(await consents()).consents.find((row) => row.name.startsWith("Persona1 ")).consentAt);
  await consent(3, false);
  let out = false;
  for (let i = 0; i < 40 && !(out = are(1, 4)); i += 1) await new Promise((resolve) => setTimeout(resolve, 250));
  check("quien lo retira sale solo, sin pedir actualizar", out, inMeta());

  // ── Meta falla ──
  mode = "down";
  await consent(4, false);
  const failed = (await owner.must(url, "PUT")).audiences[0];
  check("con Meta caído avisa y conserva la cuenta", /no respondió/.test(failed.error) && failed.sent === 2, failed);
  mode = "ok";
  const back = (await owner.must(url, "PUT")).audiences[0];
  check("al volver retira lo pendiente", back.error === null && are(1), back);
  mode = "lost";
  await consent(3, true);
  const lost = (await owner.must(url, "PUT")).audiences[0];
  mode = "ok";
  await consent(3, false);
  await owner.must(url, "PUT");
  check("si Meta recibió pero no contestó, también se puede retirar", lost.sent === 1 && are(1), [lost, inMeta()]);

  // ── Consentimientos en pantalla y celular ──
  await page.goto(`${BASE}/settings/consents`);
  await page.getByLabel("Para qué").selectOption({ label: "Anuncios en Facebook e Instagram" });
  check("el historial distingue el permiso de anuncios", await page.getByText("Autorización revocada para anuncios").first().waitFor({ timeout: 15_000 }).then(() => true, () => false));
  await page.setViewportSize({ width: 390, height: 844 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/consentimientos-celular.png` });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  const consentsFit = await fits();
  await page.goto(`${BASE}/settings/marketing`);
  await card.getByText("Personas enviadas").waitFor();
  check("en el celular no se desborda", consentsFit && await fits());
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/publicos-celular.png` });

  // ── Otro negocio, segmento borrado y quitar ──
  const other = await business("ajeno");
  const foreign = await other.must(url);
  check("otro negocio empieza vacío y no usa segmentos ajenos", foreign.audiences.length === 0 && foreign.segments.length === 0 && (await other.api(url, "POST", { segmentId: segment.id })).status >= 400, foreign);
  await owner.must(`/api/segments/saved?id=${segment.id}`, "DELETE");
  const orphan = (await owner.must(url, "PUT")).audiences[0];
  check("borrar el segmento vacía el público", are() && /segmento se borró/.test(orphan.error), orphan);
  await page.reload();
  mode = "down";
  check("si Meta no confirma, no se da por quitado", (await owner.api(url, "DELETE", { segmentId: segment.id })).status === 502 && (await owner.must(url)).audiences.length === 1);
  mode = "ok";
  await card.getByRole("button", { name: "Quitar Compran de Meta" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Quitar de Meta" }).click();
  await card.getByText("Personas enviadas").waitFor({ state: "detached" });
  check("quitarlo también lo borra en Meta", audiences.size === 0);
} finally {
  await browser.close();
  graph.close();
}
if (failures) { console.error(`${failures} comprobación(es) fallaron`); process.exit(1); }
console.log("Todo bien");

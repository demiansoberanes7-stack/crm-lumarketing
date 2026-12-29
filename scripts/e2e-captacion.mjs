/**
 * Captación de prospectos en el Dashboard: cifras, costo por campaña, filtros,
 * permisos y falla recuperable. Contra `next build` + `next start`.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const local = (url) => ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
if (!local(BASE) || !local(process.env.DATABASE_URL)) throw new Error("e2e-captacion solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const digits = String(Date.now()).slice(-6);
const phone = (n) => `664${n}${digits}`;
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const errors = [];
async function session(viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  context.setDefaultTimeout(20_000);
  await context.route("**/api/events*", (route) => route.abort());
  context.on("page", (page) => page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.message}`)));
  const api = async (path, method = "GET", data, multipart) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}), ...(multipart ? { multipart } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  return { context, api };
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};
const emailOf = (name) => `${name.toLowerCase()}-${run}@e2e.test`;
async function business(name) {
  const who = await session();
  must("alta", await who.api("/api/auth/sign-up/email", "POST", { email: emailOf(name), password: PASSWORD, name }));
  must("negocio", await who.api("/api/auth/organization", "POST", { name: `${name} ${run}` }));
  return who;
}
async function advisor(owner, name) {
  must(name, await owner.api("/api/settings/team", "POST", { name, email: emailOf(name), password: PASSWORD, role: "member" }));
  const who = await session();
  must(`entrar ${name}`, await who.api("/api/auth/sign-in/email", "POST", { email: emailOf(name), password: PASSWORD }));
  return who;
}
const shot = async (page, name, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };

const owner = await business("Costa");
const other = await business("Valle");
const ana = await advisor(owner, "Ana");
const { members } = must("miembros", await owner.api("/api/members"));
const ANA = members.find((member) => member.email === emailOf("Ana")).userId;
must("propiedad", await owner.api("/api/catalog", "POST", {
  name: "Casa del Mar", tipo: "inmueble", estado: "disponible", description: "Dos plantas.", price: 250_000_000, currency: "MXN",
  caracteristicas: { Operación: "Venta", Subtipo: "Casa", Ciudad: "Tijuana" },
}));
const house = (await owner.api("/api/catalog")).json.products.find((item) => item.name === "Casa del Mar").id;
const landing = must("página", await owner.api("/api/catalog/landing", "PATCH", { enabled: true })).path;
const { config } = must("reparto", await owner.api("/api/settings/reparto"));
must("botón", await owner.api("/api/settings/reparto", "PUT", { config: { ...config, page: { ...config.page, enabled: true } }, before: config.advisors }));

// ── Vacío: no hay cifras inventadas ──
const read = async (who, query = "") => (await who.api(`/api/dashboard/captacion?period=30d${query}`)).json;
const empty = await read(owner);
check("sin prospectos todo está en cero", empty.totals.prospects === 0 && empty.byCampaign.length === 0 && empty.spend === "disconnected", empty);

// ── Dos llegan de una campaña por la página y uno se captura a mano ──
const visit = await session();
const ask = (n, extra) => visit.api(`/api/public${landing}/asesor`, "POST", {
  requestId: crypto.randomUUID(), name: `Interesado ${n}`, phone: phone(n), consent: true, campaign: "Verano Costa", origin: "facebook",
  answers: { operacion: "Comprar", tipo: "Casa", presupuesto: "2500000", zona: "Playas", plazo: "Este mes" }, ...extra,
});
for (const [n, extra] of [[1, { propertyId: house }], [2, { answers: { operacion: "Rentar", tipo: "Casa", presupuesto: "15000", zona: "Centro", plazo: "Este mes" } }]]) must(`solicitud ${n}`, await ask(n, extra));
must("a mano", await owner.api("/api/contacts", "POST", { name: "Capturado a mano", phone: phone(3) }));
const [first] = await sql`select id, organization_id as org from contact where phone = ${`52${phone(1)}`}`;
must("asignar", await owner.api(`/api/contacts/${first.id}`, "PATCH", { assignedUserId: ANA }));
must("nota", await ana.api(`/api/contacts/${first.id}/notes`, "POST", null, { body: "Le llamé" }));
const [won] = await sql`select id from pipeline_stage where organization_id = ${first.org} and pipeline = 'prospectos' and kind = 'won' limit 1`;
await sql`update lead set stage_id = ${won.id} where contact_id = ${first.id}`;
await sql`update contact set closed_at = now() at time zone 'UTC' where id = ${first.id}`;
const today = new Date().toISOString().slice(0, 10);
await sql`insert into campaign_insight (id, organization_id, campaign_external_id, campaign_name, date_start, date_stop, currency, spend_cents) values (${`ci_${run}`}, ${first.org}, ${`ext_${run}`}, ${"VERANO  costa"}, ${today}, ${today}, 'MXN', 50000)`;

const all = await read(owner);
check("cuenta a los tres una sola vez", all.totals.prospects === 3 && all.byChannel.reduce((sum, row) => sum + row.prospects, 0) === 3, all);
check("asignado, con seguimiento, calificado y cerrado", all.totals.assigned === 1 && all.totals.followed === 1 && all.totals.qualified === 1 && all.totals.won === 1, all.totals);
check("el costo sale de la inversión de esa campaña", all.byCampaign.length === 1 && all.byCampaign[0].prospects === 2 && all.byCampaign[0].costCents === 25_000, all.byCampaign);
const byHouse = await read(owner, `&inmueble=${encodeURIComponent(all.properties[0])}`);
check("filtra por inmueble y no reparte la inversión", byHouse.totals.prospects === 1 && byHouse.byCampaign[0].costCents === null, byHouse);
must("segmento", await owner.api("/api/segments/saved", "PUT", { name: "Rentan", entity: "contacts", match: "all", rules: [{ id: "a", field: "operacion", operator: "equals", value: "Rentar" }] }));
const segmentId = (await read(owner)).segments[0]?.id;
check("filtra por segmento guardado", (await read(owner, `&segmento=${segmentId}`)).totals.prospects === 1, segmentId);
check("un segmento que no existe avisa", (await owner.api("/api/dashboard/captacion?segmento=no")).status === 404);

// ── Permisos ──
const own = await read(ana);
check("un asesor solo ve lo suyo y sin inversión", own.totals.prospects === 1 && own.spend === "hidden" && own.byCampaign.every((row) => row.spendCents === null), own);
check("un asesor no consulta a otra persona", (await ana.api("/api/dashboard/captacion?asesor=otra")).status === 403);
check("otro negocio no ve nada", (await read(other)).totals.prospects === 0);

// ── En pantalla, en el teléfono ──
const view = await owner.context.newPage();
await view.setViewportSize({ width: 390, height: 844 });
await view.goto(`${BASE}/dashboard`);
await view.getByRole("button", { name: "Ir al CRM" }).click();
const panel = view.locator("[data-acquisition]");
await panel.getByRole("button", { name: "Campaña", exact: true }).click();
await panel.getByText("$250.00").waitFor();
check("cabe en el teléfono", await panel.evaluate((node) => [...node.querySelectorAll("*")].every((item) => item.getBoundingClientRect().right <= innerWidth + 1)));
if (SHOTS) await panel.screenshot({ path: `${SHOTS}/captacion-celular.png` });
await panel.getByLabel("Filtrar por inmueble").selectOption({ index: 1 });
await panel.getByText(/Deja solo el filtro de campaña/).waitFor();
await panel.getByText("$250.00").first().waitFor({ state: "detached" });
check("explica por qué falta el costo", true);
await view.route("**/api/dashboard/captacion*", (route) => route.fulfill({ status: 500, body: "{}" }));
await panel.getByLabel("Filtrar por inmueble").selectOption("");
await view.getByText("No se pudo leer la captación.").waitFor();
await view.unroute("**/api/dashboard/captacion*");
await view.getByRole("alert").filter({ hasText: "la captación" }).getByRole("button", { name: "Reintentar" }).click();
await panel.getByLabel("Filtrar por canal").waitFor();
check("una falla se puede reintentar", true);
check("sin errores en pantalla", errors.length === 0, errors);
await sql.end();
await browser.close();
console.log(failures ? `\n${failures} fallas` : "\nTodo en orden");
process.exit(failures ? 1 : 0);

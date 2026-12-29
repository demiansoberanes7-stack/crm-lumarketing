/**
 * E2E de la trazabilidad: de la campaña de Meta al cobro y al proyecto, la
 * página de inventario con y sin permiso de medición, repetidos y fallas de
 * Meta, permisos del asesor y dos negocios separados.
 * Guion: tests/e2e/us-trazabilidad.md.
 *
 * Trae su propio Graph de mentira: la app debe correr en localhost con
 * META_GRAPH_BASE_URL=http://127.0.0.1:4010, ATRIBUCION=on y ALLOW_SIGNUP=true;
 * aquí hacen falta DATABASE_URL y META_WEBHOOK_VERIFY_TOKEN. SHOTS=<carpeta>
 * guarda capturas.
 */
import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright";
import postgres from "postgres";
import { sinAccesosRapidos } from "./lib/accesos-rapidos.mjs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const local = (url) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
if (!local(BASE) || !local(process.env.DATABASE_URL)) throw new Error("e2e-trazabilidad solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const sql = postgres(process.env.DATABASE_URL, { max: 2 });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 700)}`}`);
  if (!ok) failures += 1;
};
async function until(read, done, timeout = 25_000) {
  const end = Date.now() + timeout;
  let value = await read();
  while (!done(value) && Date.now() < end) { await new Promise((resolve) => setTimeout(resolve, 400)); value = await read(); }
  return value;
}

const run = Date.now().toString(36).replace(/\d/g, (digit) => "qrstuvwxyz"[digit]);
const digits = String(Date.now()).slice(-7);
const phone = (n) => `55${n}${digits}`;
const PASSWORD = "password-e2e-123";
const PHONE_ID = `PN-TRAZA-${run}`;
const number = (prefix) => `${prefix}${digits}`;
const NORTE = { id: number("71"), name: `Preventa Norte ${run}`, objective: "OUTCOME_LEADS", status: "ACTIVE" };
const SUR = { id: number("72"), name: `Preventa Sur ${run}`, objective: "OUTCOME_LEADS", status: "ACTIVE" };
const SET = { id: number("81"), name: "Familias", status: "ACTIVE" };
const ads = [
  { id: number("91"), name: "Video fachada", status: "ACTIVE", adset: SET, campaign: NORTE },
  { id: number("92"), name: "Carrusel sala", status: "ACTIVE", adset: { id: number("82"), name: "Inversionistas", status: "ACTIVE" }, campaign: SUR },
];
const today = new Date(Date.now() - 6 * 3_600_000).toISOString().slice(0, 10);
const insight = (campaign, spend) => ({ campaign_id: campaign.id, campaign_name: campaign.name, objective: campaign.objective, account_currency: "MXN", spend, impressions: "1000", reach: "900", clicks: "50", date_start: today, date_stop: today });
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString().replace(/\.\d+Z$/, "+0000");
const field = (name, value) => ({ name, values: [value] });
const LEAD = { id: number("61"), created_time: ago(30), campaign_id: NORTE.id, campaign_name: NORTE.name, adset_id: SET.id, adset_name: SET.name, ad_id: ads[0].id, ad_name: ads[0].name, platform: "fb", field_data: [field("full_name", `Laura ${run}`), field("phone_number", `+52${phone(1)}`), field("email", `laura-${run}@correo.mx`)] };

let graphDown = false;
const conversions = [];
const graph = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const reply = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const url = new URL(req.url, "http://graph");
    const path = url.pathname.replace(/^\/v\d+\.\d+\//, "").replace(/^\//, "");
    if (graphDown) return reply(503, { error: { message: "Service temporarily unavailable", code: 2, type: "OAuthException" } });
    if (path === "me/accounts") return reply(200, { data: [{ id: "555", name: "Página" }] });
    if (path === "555") return reply(200, { id: "555", access_token: "token-pagina" });
    if (path === "555/leadgen_forms") return reply(200, { data: [{ id: "901", name: "Formulario Norte", leads_count: 1 }] });
    if (path === "901/leads") return reply(200, { data: [LEAD] });
    if (path.endsWith("/insights")) return reply(200, { data: path.startsWith("act_") ? [insight(NORTE, "1000.00"), insight(SUR, "500.00")] : [] });
    if (path.endsWith("/campaigns")) return reply(200, { data: [NORTE, SUR] });
    if (path.endsWith("/ads")) return reply(200, { data: ads });
    if (path.endsWith("/adspixels")) return reply(200, { data: [{ id: "888", name: "CRM" }] });
    if (req.method === "POST" && path.endsWith("/events")) { conversions.push(JSON.parse(raw)); return reply(200, { events_received: 1, fbtrace_id: `t${conversions.length}` }); }
    if (req.method === "POST" && path.endsWith("/messages")) return reply(200, { messages: [{ id: `wamid.out.${run}.${Date.now()}` }] });
    return reply(200, { success: true, id: path, display_phone_number: "+52 55 0000 0000", verified_name: "Pruebas", name: "Pruebas", account_status: 1, currency: "MXN", data: [] });
  });
});
await new Promise((resolve, reject) => graph.once("error", reject).listen(Number(process.env.E2E_GRAPH_PORT ?? 4010), "127.0.0.1", resolve));

function whatsapp(id, from, name, referral) {
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: `WABA-${run}`, changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { display_phone_number: "5550000000", phone_number_id: PHONE_ID }, contacts: [{ profile: { name }, wa_id: from }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Hola, me interesa" }, ...(referral ? { referral } : {}) }] } }] }] });
  const secret = process.env.META_APP_SECRET;
  return fetch(`${BASE}/api/webhooks/wa/${process.env.META_WEBHOOK_VERIFY_TOKEN}`, { method: "POST", headers: { "content-type": "application/json", ...(secret ? { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` } : {}) }, body: raw });
}

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
async function person(viewport = { width: 1440, height: 1000 }) {
  const context = await browser.newContext({ baseURL: BASE, locale: "es-MX", timezoneId: "America/Mexico_City", serviceWorkers: "block", viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  context.setDefaultTimeout(20_000);
  await sinAccesosRapidos(context);
  const api = async (path, method = "GET", data) => { const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, timeout: 60_000, ...(data ? { data } : {}) }); return { status: res.status(), json: await res.json().catch(() => null) }; };
  const must = async (path, method, data) => { const res = await api(path, method, data); if (res.status >= 400) throw new Error(`${method ?? "GET"} ${path}: ${res.status} ${JSON.stringify(res.json)}`); return res.json; };
  return { context, api, must };
}
async function business(name) {
  const who = await person();
  await who.must("/api/auth/sign-up/email", "POST", { email: `${name}-${run}@e2e.test`, password: PASSWORD, name });
  await who.must("/api/auth/organization", "POST", { name: `${name} ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${`${name}-${run}@e2e.test`}`;
  return { ...who, org };
}

try {
  // El primer negocio de una base nueva es la plataforma: se usa uno normal.
  await business("base");
  const owner = await business("traza");
  const report = (query = "") => owner.must(`/api/trazabilidad?period=30d${query}`);
  const records = (query) => owner.must(`/api/trazabilidad/registros?period=30d&${query}`);
  const campaign = (data, key) => data.byCampaign.find((row) => row.key === `meta_ads:${key.id}`);
  const contactOf = async (q) => (await owner.must(`/api/contacts?q=${encodeURIComponent(q)}`)).contacts[0];
  const { members: [me] } = await owner.must("/api/members");

  const empty = await report();
  check("sin datos no inventa costos ni retorno", empty.totals.prospects === 0 && empty.totals.spendCents === null && empty.totals.roas === null, empty.totals);

  // ── 1. De la campaña de Meta a la venta ──
  await owner.must("/api/settings/reparto", "PUT", { config: { enabled: true, advisors: { [me.userId]: { participates: true } }, page: { enabled: true } }, before: {} });
  await owner.must("/api/integrations/meta_ads", "POST", { adAccountId: "act_1", accessToken: "token-de-prueba" });
  await owner.must("/api/settings/meta-leads", "PUT", { pageId: "555", pageName: "Página", importDays: 7, datasetId: null, datasetName: null });
  await owner.must("/api/settings/meta-leads", "POST");
  const laura = await until(() => contactOf(`Laura ${run}`), Boolean);
  check("el formulario de Meta crea el prospecto", Boolean(laura), laura);
  const [touch] = await sql`select * from attribution_event where organization_id = ${owner.org} and contact_id = ${laura.id} and touch_type = 'first'`;
  check("guarda campaña, conjunto, anuncio, formulario y prospecto de Meta", touch?.campaign_external_id === NORTE.id && touch.ad_set_external_id === SET.id && touch.ad_external_id === ads[0].id && touch.form_external_id === "901" && touch.lead_external_id === LEAD.id, touch);
  await until(() => sql`select 1 from ad_creative where organization_id = ${owner.org}`, (rows) => rows.length === 2);

  await owner.must("/api/settings/whatsapp", "PUT", { wabaId: `WABA-${run}`, phoneNumberId: PHONE_ID, token: `tok-${run}` });
  await whatsapp(`wamid.${run}.1`, `521${phone(2)}`, `Marcos ${run}`, { source_type: "ad", source_id: ads[1].id, source_url: "https://fb.me/x", headline: "Tu nuevo hogar", ctwa_clid: `clid-${run}` });
  const marcos = await until(() => contactOf(`Marcos ${run}`), Boolean);
  // El toque se anota y enseguida se completa con su campaña: se espera ese segundo paso.
  const [click] = await until(() => sql`select * from attribution_event where organization_id = ${owner.org} and contact_id = ${marcos?.id ?? ""} and touch_type = 'last'`, (rows) => Boolean(rows[0]?.campaign_external_id), 10_000);
  check("el clic a WhatsApp solo trae el anuncio y el CRM encuentra su campaña", click?.ad_external_id === ads[1].id && click.campaign_external_id === SUR.id && click.campaign_name === SUR.name, click);

  await whatsapp(`wamid.${run}.2`, `521${phone(1)}`, `Laura ${run}`);
  const quote = async (contactId, unitPrice) => (await owner.must("/api/quotes", "POST", { contactId, items: [{ name: "Departamento Norte", quantity: 1, unitPrice }], taxRate: 0 }));
  const created = await quote(laura.id, 5_000_000);
  const quoteId = created.quoteId;
  const [before] = await sql`select lead_id, status from quote where id = ${quoteId}`;
  check("la cotización queda ligada a la oportunidad", Boolean(before?.lead_id), before);
  const drafted = await report();
  check("cotizar no es vender", drafted.totals.sales === 0 && drafted.totals.contractedCents === 0, drafted.totals);
  // Enviarla por WhatsApp fuera de ventana no es lo que se prueba aquí.
  await sql`update quote set status = 'sent' where id = ${quoteId}`;
  await owner.must(`/api/quotes/${quoteId}/status`, "POST", { status: "accepted" });
  const [stage] = await sql`select s.kind, l.amount_cents, c.closed_at from lead l join pipeline_stage s on s.id = l.stage_id join contact c on c.id = l.contact_id where l.id = ${before.lead_id}`;
  check("aceptarla registra la venta, gana la oportunidad y marca el cierre", stage?.kind === "won" && Number(stage.amount_cents) === 5_000_000 && stage.closed_at !== null, stage);
  const again = await owner.api(`/api/quotes/${quoteId}/status`, "POST", { status: "accepted" });
  const wins = await sql`select 1 from lead_stage_event where organization_id = ${owner.org} and contact_id = ${laura.id} and to_stage_kind = 'won'`;
  check("aceptarla otra vez no la cuenta dos veces", wins.length === 1, [again.status, wins.length]);

  const [charge] = await sql`select id from charge where organization_id = ${owner.org} and quote_id = ${quoteId}`;
  await owner.must("/api/charges", "POST", { chargeId: charge.id, monto: 3_000_000, metodo: "Transferencia", referencia: `Anticipo ${run}` });
  await until(report, (data) => campaign(data, NORTE)?.spendCents === 100_000);
  const full = await report();
  check("la campaña llega hasta el ingreso", (({ prospects, sales, customers, contractedCents, collectedCents, spendCents, costPerLeadCents, costPerCustomerCents, roas } = {}) => prospects === 1 && sales === 1 && customers === 1 && contractedCents === 5_000_000 && collectedCents === 3_000_000 && spendCents === 100_000 && costPerLeadCents === 100_000 && costPerCustomerCents === 100_000 && roas === 30)(campaign(full, NORTE)), campaign(full, NORTE));
  check("la otra campaña tiene su prospecto y ninguna venta", campaign(full, SUR)?.prospects === 1 && campaign(full, SUR)?.sales === 0 && campaign(full, SUR)?.roas === 0, campaign(full, SUR));
  check("cada anuncio aparece con su conjunto", full.byAd.some((row) => row.name === "Video fachada" && row.parent === `${NORTE.name} › Familias`), full.byAd);
  const sold = await records(`indicador=ventas&campana=meta_ads:${NORTE.id}`);
  check("el número abre sus registros", sold.total === 1 && sold.records[0].title === `Laura ${run}` && sold.records[0].evidence === "confirmada", sold);
  const spendFiltered = await report("&fuente=Facebook");
  check("con filtro de fuente no reparte la inversión", spendFiltered.totals.spendCents === null, spendFiltered.totals);

  // ── 2. Proyecto y rentabilidad ──
  const [linked] = await sql`select project_id from project_quote where organization_id = ${owner.org} and quote_id = ${quoteId}`;
  const projectId = linked.project_id;
  await sql`update project set service = ${`Diseño ${run}`} where id = ${projectId}`;
  const control = (data) => owner.must(`/api/projects/${projectId}/control`, "POST", data);
  await control({ action: "budget.set", amountCents: 1_000_000, minutes: 600, hourlyCostCents: 60_000 });
  await control({ action: "expense.add", description: "Render", kind: "Servicios", amountCents: 700_000 });
  await control({ action: "time.add", taskId: null, minutes: 120, date: new Date().toISOString() });
  const profit = (await report()).projects.find((row) => row.id === projectId);
  const screen = (await owner.must(`/api/projects/${projectId}/control`)).finance ?? (await owner.must(`/api/projects/${projectId}/control`)).control?.finance;
  check("costo real y estimado, por cobrar y margen del proyecto", profit?.contractedCents === 5_000_000 && profit.collectedCents === 3_000_000 && profit.pendingCents === 2_000_000 && profit.costCents === 820_000 && profit.estimatedCostCents === 1_300_000 && profit.profitCents === 3_700_000 && profit.marginPercent === 74, profit);
  check("son las mismas cuentas que en el proyecto", screen?.profitCents === profit?.profitCents && screen?.costCents === profit?.costCents, screen);
  check("vender no termina el proyecto", profit?.status !== "cerrado" && profit?.progress < 100, profit);
  const second = await owner.must("/api/projects", "POST", { name: `Segundo ${run}`, contactId: laura.id });
  const secondId = second.id ?? second.project?.id;
  await sql`insert into project_quote (id, organization_id, project_id, quote_id) values (${`pq_${run}`}, ${owner.org}, ${secondId}, ${quoteId})`.catch(() => null);
  const shared = await report();
  check("una cotización en dos proyectos se suma una vez", shared.profitByClient.find((row) => row.name === `Laura ${run}`)?.contractedCents === 5_000_000, shared.profitByClient);

  // ── 3. Página de inventario y Google Analytics ──
  const bad = await owner.api("/api/catalog/landing", "PATCH", { enabled: true, analyticsId: "UA-1" });
  const { path: landing } = await owner.must("/api/catalog/landing", "PATCH", { enabled: true, whatsapp: "5512345678", analyticsId: "G-PRUEBA1234" });
  check("solo acepta un ID de medición real", bad.status === 422, bad);
  const home = (await owner.must("/api/catalog", "POST", { name: `Casa Encino ${run}`, tipo: "inmueble", estado: "disponible", price: 200_000_000, currency: "MXN", caracteristicas: { Operación: "Venta", Subtipo: "Casa", Ciudad: "Tijuana" } })).product;
  const visit = await person({ width: 390, height: 844 });
  const google = [];
  await visit.context.route("**/*googletagmanager.com/**", (route) => { google.push(route.request().url()); return route.fulfill({ contentType: "text/javascript", body: "" }); });
  const web = await visit.context.newPage();
  await web.goto(`${landing}?utm_source=facebook&utm_medium=paid&utm_campaign=${encodeURIComponent(NORTE.name)}&utm_content=${encodeURIComponent("Video fachada")}&fbclid=FB${run}`);
  await web.getByText("¿Nos permites usar Google Analytics").waitFor();
  check("sin permiso no carga nada de Google", google.length === 0 && await web.evaluate(() => typeof window.gtag === "undefined"), google);
  if (SHOTS) await web.screenshot({ path: `${SHOTS}/pagina-permiso.png` });
  await web.getByRole("button", { name: "Aceptar", exact: true }).click();
  await web.getByRole("link", { name: new RegExp(`Casa Encino ${run}`) }).first().click();
  await web.waitForURL(/prd|propiedad|inventario\/[^/]+\/[^/?]+/);
  const events = () => web.evaluate(() => (window.dataLayer ?? []).map((item) => Array.from(item)));
  const seen = await until(events, (list) => list.some((item) => item[1] === "view_item"));
  check("con permiso mide la propiedad vista", google.length > 0 && seen.some((item) => item[1] === "view_item" && item[2].item_id === home.id), seen);
  check("los anuncios de Google siguen negados", seen.some((item) => item[0] === "consent" && item[2].ad_storage === "denied"), seen);
  const ask = (extra) => fetch(`${BASE}/api/public${landing}/asesor`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestId: randomUUID(), name: `Nadia ${run}`, phone: phone(3), consent: true, propertyId: home.id, answers: { operacion: "Comprar", tipo: "Casa", presupuesto: "2500000", zona: "Playas", plazo: "Este mes" }, ...extra }) });
  const tracking = await web.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith("origen:")).map((key) => JSON.parse(sessionStorage.getItem(key)))[0]);
  check("recuerda la campaña al navegar", tracking?.utm_campaign === NORTE.name && tracking.click_id === `FB${run}`, tracking);
  const requestId = randomUUID();
  const asked = [await ask({ requestId, tracking }), await ask({ requestId, tracking })];
  check("la solicitud entra aunque se repita", asked.every((res) => res.status < 300), await Promise.all(asked.map((res) => res.text())));
  const nadia = await contactOf(`Nadia ${run}`);
  const visits = await sql`select * from attribution_event where organization_id = ${owner.org} and contact_id = ${nadia.id}`;
  check("el prospecto web queda con sus UTM, su clic y su página, una sola vez por toque", visits.length > 0 && visits.length <= 2 && visits.some((row) => row.utm_campaign === NORTE.name && row.click_id === `FB${run}` && row.click_id_type === "fbclid" && row.landing_path?.startsWith("/inventario/")), visits);
  const web3 = await report();
  check("cuenta en la campaña, como dato parcial", campaign(web3, NORTE)?.prospects === 2 && web3.totals.coverage.parcial === 1, [campaign(web3, NORTE), web3.totals.coverage]);
  check("una visita sin permiso ni solicitud no crea contactos", (await owner.must("/api/contacts")).contacts.length === 3);
  await visit.context.close();

  // ── 4. Repetidos y fallas ──
  await whatsapp(`wamid.${run}.1`, `521${phone(2)}`, `Marcos ${run}`, { source_type: "ad", source_id: ads[1].id, ctwa_clid: `clid-${run}` });
  await owner.must("/api/settings/meta-leads", "POST");
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  const repeated = await sql`select contact_id, touch_type, count(*)::int as n from attribution_event where organization_id = ${owner.org} group by 1, 2 having count(*) > 1`;
  check("los avisos repetidos no duplican contactos ni toques", repeated.length === 0 && (await owner.must("/api/contacts")).contacts.length === 3, repeated);

  await sql`insert into contact (id, organization_id, channel, wa_identity, phone, name) values (${`ct_dup_${run}`}, ${owner.org}, 'messenger', ${`psid:${run}`}, ${`+52 ${phone(1)}`}, 'L. Pérez'), (${`ct_nom_${run}`}, ${owner.org}, 'messenger', ${`psid:n${run}`}, null, ${`Laura ${run}`})`;
  const quality = await owner.must("/api/trazabilidad/calidad");
  const pair = quality.pairs.find((item) => [item.a.id, item.b.id].includes(`ct_dup_${run}`));
  check("propone como repetidos a los del mismo teléfono", pair?.signals.includes("telefono") && pair.confidence === "alta", quality.pairs);
  check("no propone a quien solo se llama igual", !quality.pairs.some((item) => [item.a.id, item.b.id].includes(`ct_nom_${run}`)), quality.pairs);
  await owner.must("/api/trazabilidad/calidad", "POST", { contactos: [pair.a.id, pair.b.id], decision: "misma_persona" });
  const joined = await owner.must(`/api/contacts/ct_dup_${run}/trayecto`);
  check("confirmarlo une el recorrido sin borrar ninguna ficha", joined.same[0]?.id === laura.id && joined.touches.some((item) => item.campaign === NORTE.name) && (await owner.must("/api/contacts")).contacts.length === 5, joined);

  const once = await report();
  check("y cuenta como un solo prospecto", once.totals.prospects === 4 && campaign(once, NORTE)?.prospects === 2, [once.totals.prospects, campaign(once, NORTE)]);

  await sql`insert into quote (id, organization_id, quote_number, status, currency, subtotal, total, accepted_at) values (${`qt_sin_${run}`}, ${owner.org}, ${`SIN-${run}`}, 'accepted', 'MXN', 100, 100, now() at time zone 'UTC')`;
  await owner.must("/api/charges", "POST", { monto: 12_300, metodo: "Efectivo", referencia: "Mostrador" });
  const checks = Object.fromEntries((await owner.must("/api/trazabilidad/calidad")).checks.map((item) => [item.id, item]));
  check("señala la venta y el cobro sin cliente", checks["ventas-sin-cliente"].count === 1 && checks["cobros-sin-cliente"].count === 1, [checks["ventas-sin-cliente"], checks["cobros-sin-cliente"]]);
  check("cada revisión dice su regla, su fuente y cuántos revisó", Object.values(checks).every((item) => item.rule && item.source && item.total >= item.count), checks);
  const orphan = await report();
  check("cuentan en el total, sin campaña inventada", orphan.totals.orphanSales === 1 && orphan.totals.orphanCollectedCents === 12_300 && campaign(orphan, NORTE).collectedCents === 3_000_000, orphan.totals);

  graphDown = true;
  await owner.api("/api/integrations/meta_ads", "POST", { adAccountId: "act_1", accessToken: "token-de-prueba" });
  const failed = await until(() => owner.must("/api/trazabilidad/calidad"), (data) => data.syncs.find((item) => item.id === "meta_ads").status === "error");
  const sync = failed.syncs.find((item) => item.id === "meta_ads");
  check("si Meta falla se dice, con la última lectura buena", sync.status === "error" && sync.lastAt && !JSON.stringify(failed).includes("token-de-prueba"), sync);
  check("y lo ya leído no se pierde", campaign(await report(), NORTE)?.spendCents === 100_000);
  graphDown = false;

  // Una negociación cerrada también es venta.
  const dossier = await owner.must("/api/expedientes", "POST", { title: `Casa Sur ${run}`, contactId: marcos.id });
  await owner.must(`/api/expedientes/${dossier.id}/balance`, "PATCH", { gananciaCents: 900_000 });
  await owner.must(`/api/expedientes/${dossier.id}/balance`, "PATCH", { status: "cerrado" });
  const closed = await report();
  check("cerrar la negociación suma la venta a su campaña", campaign(closed, SUR)?.sales === 1 && campaign(closed, SUR).contractedCents === 900_000 && campaign(closed, SUR).collectedCents === 900_000, campaign(closed, SUR));

  // Los dólares se enseñan, pero no se suman a los pesos.
  await owner.must("/api/charges", "POST", { monto: 50_000, currency: "USD", metodo: "Transferencia", contactId: marcos.id, referencia: `Dólares ${run}` });
  const dollars = await report();
  check("un cobro en dólares no entra al total en pesos", campaign(dollars, SUR).collectedCents === 900_000 && dollars.totals.collectedCents === closed.totals.collectedCents && dollars.totals.foreignPayments === 1, dollars.totals);
  const paidList = await records("indicador=cobros");
  const story = await owner.must(`/api/contacts/${marcos.id}/trayecto`);
  check("la lista y el recorrido lo dicen en dólares", paidList.records.some((row) => row.cents === 50_000 && row.currency === "USD") && story.steps.some((step) => step.kind === "cobro" && step.cents === 50_000 && step.currency === "USD") && story.totals.collectedCents === 900_000, [paidList.records, story]);

  // ── 5. Permisos y negocios separados ──
  const advisor = await person();
  await owner.must("/api/settings/team", "POST", { name: `Aldo ${run}`, email: `aldo-${run}@e2e.test`, password: PASSWORD, role: "member" });
  await advisor.must("/api/auth/sign-in/email", "POST", { email: `aldo-${run}@e2e.test`, password: PASSWORD });
  const aldo = (await owner.must("/api/members")).members.find((item) => item.name === `Aldo ${run}`);
  await owner.must(`/api/contacts/${nadia.id}`, "PATCH", { assignedUserId: aldo.userId });
  const limited = await advisor.must("/api/trazabilidad?period=30d");
  check("el asesor solo ve sus prospectos, sin cobros ni inversión", limited.totals.prospects === 1 && limited.totals.collectedCents === null && limited.totals.spendCents === null && limited.projects === null && limited.spendState === null && !JSON.stringify(limited).includes(`Laura ${run}`), limited.totals);
  const denied = [await advisor.api(`/api/trazabilidad?asesor=${me.userId}`), await advisor.api("/api/trazabilidad/registros?indicador=cobros"), await advisor.api("/api/trazabilidad/calidad"), await advisor.api(`/api/contacts/${laura.id}/trayecto`)].map((res) => res.status);
  check("lo demás se le niega", denied.join() === "403,403,403,404", denied);
  const other = await business("ajena");
  const foreign = await other.must("/api/trazabilidad?period=1y");
  check("otro negocio no ve nada", foreign.totals.prospects === 0 && foreign.byCampaign.length === 0 && foreign.options.campaigns.length === 0, foreign.totals);
  const crossed = [await other.api(`/api/contacts/${laura.id}/trayecto`), await other.api("/api/trazabilidad/calidad", "POST", { contactos: [laura.id, marcos.id], decision: "misma_persona" }), await other.api("/api/expedientes", "POST", { title: "Ajeno", contactId: laura.id }), await other.api(`/api/trazabilidad?asesor=${me.userId}`)].map((res) => res.status);
  check("ni con el número de una ficha ajena", crossed.join() === "404,404,422,404", crossed);
  check("sin sesión no responde", (await fetch(`${BASE}/api/trazabilidad`)).status === 401);
  check("un filtro raro se rechaza", (await owner.api("/api/trazabilidad?desde=2026-13-40&hasta=2026-01-01")).status === 422 && (await owner.api("/api/trazabilidad/registros?indicador=constructor")).status === 422);

  // ── Pantallas ──
  const page = await owner.context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Del anuncio a la venta" }).click();
  await page.getByRole("heading", { name: "Del anuncio a la venta" }).waitFor();
  await page.locator("[data-trace-totals]").waitFor();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/resumen.png` });
  await page.getByRole("button", { name: /^Ventas: / }).first().click();
  await page.locator("[data-trace-records]").getByRole("link", { name: `Laura ${run}` }).waitFor();
  check("un indicador abre su lista de registros", true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/registros.png` });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Campañas", exact: true }).click();
  await page.locator(`[data-trace-row="meta_ads:${NORTE.id}"]`).getByText("30 por 1").waitFor();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/campanas.png` });
  await page.getByText("Más filtros").click();
  await page.getByLabel("Filtrar por campaña").selectOption(`meta_ads:${SUR.id}`);
  await page.locator(`[data-trace-row="meta_ads:${NORTE.id}"]`).waitFor({ state: "detached" });
  check("el filtro queda en la dirección", page.url().includes("campana=") && await page.locator(`[data-trace-row="meta_ads:${SUR.id}"]`).isVisible(), page.url());
  await page.getByRole("button", { name: "Quitar filtros" }).click();
  await page.getByRole("button", { name: "Proyectos", exact: true }).click();
  await page.locator(`[data-trace-project="${projectId}"]`).waitFor();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/proyectos.png` });
  await page.getByRole("button", { name: "Calidad de datos" }).click();
  await page.locator("[data-quality-check='ventas-sin-cliente']").waitFor();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/calidad.png` });
  await page.goto(`/contacts?contact=${laura.id}`);
  await page.getByText("Origen y recorrido").click();
  await page.locator("[data-journey-step='cobro']").waitFor();
  const steps = await page.locator("[data-journey-step]").evaluateAll((items) => items.map((item) => item.getAttribute("data-journey-step")));
  check("la ficha cuenta el recorrido completo", ["llegada", "conversacion", "etapa", "cotizacion", "venta", "cobro", "proyecto"].every((kind) => steps.includes(kind)), steps);
  await page.locator("[data-contact-journey]").scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ficha.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const view of ["resumen", "campanas", "vendedores", "proyectos", "calidad"]) {
    await page.goto(`/dashboard/trazabilidad?vista=${view}`);
    await page.locator("[data-trace] h3").first().waitFor();
    const wide = await page.evaluate(() => [...document.querySelectorAll("[data-trace] *")].filter((item) => item.getBoundingClientRect().right > innerWidth + 1 && !item.closest("[aria-label='Vista']")).length + (document.documentElement.scrollWidth > innerWidth + 1 ? 1 : 0));
    check(`cabe en el celular: ${view}`, wide === 0, wide);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/celular-${view}.png` });
  }
  check("sin errores en pantalla", problems.length === 0, problems);
} catch (error) {
  console.error(error);
  failures += 1;
} finally {
  await browser.close();
  graph.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

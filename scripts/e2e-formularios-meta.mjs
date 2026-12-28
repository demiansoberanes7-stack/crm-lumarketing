/**
 * E2E de los formularios de Meta: el dueño conecta su página desde Ajustes →
 * Marketing, quien llenó un formulario aparece en Prospectos y en el Pipeline, y
 * su avance regresa a Meta sin datos personales. Incluye token vencido, conjunto
 * de datos sin acceso, permisos recortados, envíos repetidos y sin teléfono.
 * Guion: tests/e2e/us-formularios-meta.md
 *
 * Trae su propio Graph de mentira: la app debe arrancar con
 * META_GRAPH_BASE_URL=http://127.0.0.1:4010 y ALLOW_SIGNUP=true. SHOTS=<carpeta>
 * guarda capturas.
 */
import { createServer } from "node:http";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const GRAPH_PORT = Number(process.env.E2E_GRAPH_PORT ?? 4010);
const SHOTS = process.env.SHOTS;
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-formularios-meta solo puede ejecutarse contra localhost");
}

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
}

const run = Date.now().toString(36).replace(/\d/g, (digit) => "qrstuvwxyz"[digit]);
const digits = String(Date.now()).slice(-7);
const phone = (n) => `55${n}${digits}`;
const TOKEN = "token-de-prueba-9876";
const PAGE_TOKEN = "token-de-la-pagina";
const field = (name, value) => ({ name, values: [value] });
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString().replace(/\.\d+Z$/, "+0000");
let leadNumber = 12345678900000000n;
const submission = (minutes, ...answers) => ({
  id: String(leadNumber++), created_time: ago(minutes), campaign_id: "77", campaign_name: "Casas de verano",
  ad_name: "Video 1", platform: "ig", field_data: answers,
});

const forms = {
  901: [
    submission(300, field("full_name", `Ana ${run}`), field("phone_number", `+52${phone(1)}`), field("email", `ana-${run}@correo.mx`), field("¿qué_zona_te_interesa?", "Del Valle")),
    submission(200, field("full_name", "Otro nombre"), field("phone_number", phone(2))),
    submission(60 * 24 * 30, field("full_name", `Antigua ${run}`), field("phone_number", phone(3))),
  ],
  902: [
    submission(100, field("full_name", `Solo Correo ${run}`), field("email", `solo-${run}@correo.mx`)),
    submission(90, field("full_name", "<test lead: dummy data for full_name>"), field("phone_number", "<test lead: dummy data for phone_number>")),
  ],
};

let mode = "ok"; // expired | nodataset | noads | down
const events = [];
const wrongToken = [];
const graph = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const reply = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const fail = (status, code, message, error_subcode) => reply(status, { error: { message, code, error_subcode, type: "OAuthException" } });
    const url = new URL(req.url, "http://graph");
    const path = url.pathname.replace(/^\/v\d+\.\d+\//, "");
    const token = (req.headers.authorization ?? "").replace("Bearer ", "");
    if (mode === "down") return fail(503, 2, "Service temporarily unavailable");
    if (mode === "expired") return fail(401, 190, "Session has expired");
    if (path === "me/accounts") return reply(200, { data: [{ id: "555", name: "Inmobiliaria de prueba" }] });
    if (path === "555") return reply(200, { id: "555", access_token: PAGE_TOKEN });
    if (path.endsWith("/adspixels")) return reply(200, { data: [{ id: "888", name: "CRM de prueba" }] });
    if (path === "555/leadgen_forms" || path.endsWith("/leads")) {
      if (token !== PAGE_TOKEN) { wrongToken.push(path); return fail(403, 200, "Requires page token"); }
      if (path === "555/leadgen_forms") {
        return reply(200, { data: Object.entries(forms).map(([id, leads]) => ({ id, name: `Formulario ${id}`, leads_count: leads.length })) });
      }
      const fields = url.searchParams.get("fields");
      if (mode === "noads" && fields.includes("campaign_name")) return fail(400, 100, "(#100) Requires ads_management");
      const since = JSON.parse(url.searchParams.get("filtering"))[0].value;
      // De una en una, para obligar a recorrer las páginas.
      const all = forms[path.split("/")[0]].filter((lead) => Date.parse(lead.created_time) / 1000 > since);
      const at = Number(url.searchParams.get("after") ?? 0);
      const asked = fields.split(",");
      return reply(200, {
        data: all.slice(at, at + 1).map((lead) => Object.fromEntries(Object.entries(lead).filter(([key]) => asked.includes(key)))),
        paging: { cursors: { after: String(at + 1) }, ...(at + 1 < all.length ? { next: "http://graph/siguiente" } : {}) },
      });
    }
    if (req.method === "POST" && path === "888/events") {
      if (mode === "nodataset") return fail(400, 100, "Unsupported post request. Object with ID '888' does not exist", 33);
      events.push(JSON.parse(raw));
      return reply(200, { events_received: 1, fbtrace_id: "x" });
    }
    return reply(200, { id: path, name: "Cuenta de prueba", account_status: 1, currency: "MXN", data: [] });
  });
});
await new Promise((resolve, reject) => graph.once("error", reject).listen(GRAPH_PORT, "127.0.0.1", resolve));

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const context = await browser.newContext({ locale: "es-MX", viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, extraHTTPHeaders: { origin: BASE } });
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, data });
    const body = await res.json().catch(() => null);
    if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${JSON.stringify(body)}`);
    return body;
  };
  const people = async (estado, q) => (await call(`/api/contacts?estado=${estado}&q=${encodeURIComponent(q)}`)).contacts;
  const settings = "/api/settings/meta-leads";

  await call("/api/auth/sign-up/email", "POST", { email: `formularios-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" });
  await call("/api/auth/organization", "POST", { name: `Formularios ${run}` });
  // Reparto encendido con una sola persona: lo que llega del anuncio ya trae asesor.
  const { members: [me] } = await call("/api/members");
  await call("/api/settings/reparto", "PUT", { config: { enabled: true, advisors: { [me.userId]: { participates: true } } }, before: {} });
  // Ficha antigua, guardada sin lada: la misma persona llena un formulario después.
  const known = await call("/api/contacts", "POST", { name: `Conocida ${run}`, phone: phone(2), medium: "llamada" });

  const page = await context.newPage();
  const card = page.getByRole("region", { name: "Formularios de Meta" });
  await page.goto(`${BASE}/settings/marketing`);
  check("sin Meta Ads explica qué falta", await card.getByText("Primero guarda el token").waitFor({ timeout: 30_000 }).then(() => true, () => false));

  await call("/api/integrations/meta_ads", "POST", { adAccountId: "act_1", accessToken: TOKEN });
  await page.reload();
  await card.getByRole("button", { name: "Conectar formularios" }).click();
  await card.getByLabel("Página de Facebook").waitFor();
  check("propone la página y el conjunto de datos", await card.getByLabel("Página de Facebook").inputValue() === "555"
    && await card.getByLabel("Contarle a Meta qué prospectos avanzan").inputValue() === "888");
  check("dice qué datos salen", await card.getByText("No se envían nombre, teléfono, correo ni montos.").isVisible());
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/conectar.png` });
  await card.getByRole("button", { name: "Guardar conexión" }).click();
  await card.getByText("Recibiendo").waitFor({ timeout: 30_000 });
  check("la tarjeta lista a quien llegó", await card.getByRole("link", { name: `Ana ${run}` }).isVisible());
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/recibiendo.png` });

  let view = await call(settings);
  check("entran los de 7 días y no los viejos", view.activity.received === 4 && view.activity.waiting === 0, view.activity);
  check("lee con el token de la página", wrongToken.length === 0, wrongToken);
  check("ningún token sale al navegador", !JSON.stringify(view).includes("token-de"), view);

  const [ana] = await people("prospecto", `Ana ${run}`);
  check("está en Prospectos con lada, origen y etapa", ana?.phone === `52${phone(1)}` && ana.source.value === "anuncio" && ana.stageName === "Nuevo contacto", ana);
  check("su ficha trae correo y campaña", ana?.ficha.email === `ana-${run}@correo.mx` && ana.ficha["campaña"] === "Casas de verano", ana?.ficha);
  const notes = JSON.stringify(await call(`/api/contacts/${ana.id}/notes`));
  check("la nota conserva sus respuestas", notes.includes("¿Qué zona te interesa?: Del Valle") && notes.includes("Casas de verano"), notes);
  check("lo que contestó también queda como dato", ana.ficha.zona_interes === "Del Valle" && ana.ficha.anuncio === "Video 1", ana.ficha);
  const { history } = await call("/api/settings/reparto");
  check("el prospecto del anuncio se reparte y la prueba de Meta no", ana.assignedUserId === me.userId && history.some((row) => row.contact === `Ana ${run}` && row.reason === "auto") && !history.some((row) => row.contact === "Prueba de Meta"), history);
  const same = await people("prospecto", phone(2));
  check("quien ya existía no se duplica ni cambia de nombre", same.length === 1 && same[0].id === known.contact.id && same[0].name === `Conocida ${run}`, same);
  const [mailOnly] = await people("prospecto", `Solo Correo ${run}`);
  check("sin teléfono entra como borrador", mailOnly?.isDraft === true && mailOnly.ficha.email === `solo-${run}@correo.mx`, mailOnly);

  await page.goto(`${BASE}/prospectos`);
  check("se ve en la pantalla de Prospectos", await page.getByText(`Ana ${run}`).first().waitFor({ timeout: 30_000 }).then(() => true, () => false));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/prospectos.png` });

  const names = (id) => events.filter((event) => event.data[0].user_data.lead_id === id).map((event) => event.data[0].event_name);
  const anaLead = forms[901][0].id;
  check("Meta recibe el alta de cada uno, menos la prueba", events.length === 3 && names(anaLead).join() === "Prospecto nuevo" && names(forms[902][1].id).length === 0, events);

  // Repetir no duplica nada.
  await call(settings, "POST");
  view = await call(settings);
  check("revisar otra vez no repite envíos ni prospectos", view.activity.received === 4 && events.length === 3, view.activity);

  // Avanza en el Pipeline mientras Meta no ve el conjunto de datos.
  const { stages, leads } = await call("/api/pipeline/board?pipeline=prospectos");
  const lead = leads.find((item) => item.contact.id === ana.id).id;
  mode = "nodataset";
  await call(`/api/pipeline/leads/${lead}`, "PATCH", { stageId: stages.find((stage) => stage.name === "Visita agendada").id });
  await call(settings, "POST");
  view = await call(settings);
  check("sin acceso al conjunto de datos avisa y guarda el avance", /conjunto de datos/.test(view.status.sendError ?? "") && view.activity.rejected === 0 && events.length === 3, view.status);
  mode = "ok";
  await call(settings, "POST");
  check("al volver el acceso se envía «Prospecto calificado»", names(anaLead).join() === "Prospecto nuevo,Prospecto calificado", names(anaLead));

  await call(`/api/contacts/${ana.id}`, "PATCH", { estado: "cliente" });
  await call(settings, "POST");
  check("convertir a cliente se reporta una vez", names(anaLead).join() === "Prospecto nuevo,Prospecto calificado,Cliente", names(anaLead));
  const wire = JSON.stringify(events);
  check("a Meta no viajan datos personales", ![run, digits, "correo.mx", "Del Valle"].some((secret) => wire.includes(secret)), wire);
  check("cada evento lleva la forma que pide Meta", events.every(({ data: [event] }) => event.action_source === "system_generated"
    && event.custom_data.event_source === "crm" && event.event_time * 1000 > Date.now() - 3_600_000), events[0]);

  // Token vencido: se ve en la pantalla y no se pierde a nadie.
  mode = "expired";
  forms[901].push(submission(0, field("full_name", `Tardía ${run}`), field("phone_number", phone(4))));
  await call(settings, "POST");
  await page.goto(`${BASE}/settings/marketing`);
  check("el token vencido se avisa en palabras claras", await card.getByText("El token de Meta venció").waitFor({ timeout: 30_000 }).then(() => true, () => false));
  mode = "noads";
  await card.getByRole("button", { name: "Revisar ahora" }).click();
  await card.getByRole("link", { name: `Tardía ${run}` }).waitFor({ timeout: 30_000 });
  check("al renovarlo entra lo atrasado, aun sin permiso de ver la campaña", (await people("prospecto", `Tardía ${run}`)).length === 1);
  await card.getByRole("link", { name: `Tardía ${run}` }).click();
  check("el enlace abre su ficha", await page.getByText(`52${phone(4)}`).first().waitFor({ timeout: 30_000 }).then(() => true, () => false));
  mode = "down";
  const rejected = await context.request.put(BASE + settings, { data: { pageId: "555", pageName: "x", importDays: 7, datasetId: null, datasetName: null } });
  check("si Meta no responde no guarda la conexión", rejected.status() === 502 && (await call(settings)).config.datasetId === "888", rejected.status());

  mode = "ok";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/settings/marketing`);
  await card.getByText("Recibiendo").waitFor({ timeout: 30_000 });
  check("en el celular no se desborda", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/celular.png` });

  // Otro negocio no ve nada de esto.
  const other = await browser.newContext({ extraHTTPHeaders: { origin: BASE } });
  await other.request.post(`${BASE}/api/auth/sign-up/email`, { data: { email: `otro-${run}@e2e.test`, password: "password-e2e-123", name: "Otra" } });
  await other.request.post(`${BASE}/api/auth/organization`, { data: { name: `Otro ${run}` } });
  const foreign = await (await other.request.get(BASE + settings)).json();
  check("otro negocio empieza vacío", foreign.config === null && foreign.activity?.recent.length === 0, foreign);

  await call(settings, "DELETE");
  view = await call(settings);
  check("desconectar conserva a los prospectos", view.config === null && (await people("prospecto", `Tardía ${run}`)).length === 1);
} finally {
  await browser.close();
  graph.close();
}
if (failures) {
  console.error(`${failures} comprobación(es) fallaron`);
  process.exit(1);
}
console.log("Todo bien");

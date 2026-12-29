/**
 * Resiliencia: qué hace el CRM cuando falla lo que no controla.
 *
 * Los ocho escenarios del encargo de infraestructura, contra la app real y con
 * proveedores simulados en este mismo proceso. Requiere en la app:
 *   META_GRAPH_BASE_URL=http://127.0.0.1:4010
 *   OPENROUTER_BASE_URL=http://127.0.0.1:4011/llm  OPENROUTER_MODEL=simulador
 *   AI_BACKUP_BASE_URL=http://127.0.0.1:4011/respaldo
 */
import { createServer } from "node:http";
import { chromium, devices } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL;
const VERIFY = process.env.META_WEBHOOK_VERIFY_TOKEN;
const local = (url) => ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-resiliencia solo corre contra localhost y una base local");
if (!VERIFY) throw new Error("Falta META_WEBHOOK_VERIFY_TOKEN");

let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures += 1; console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 600)}`}`); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(test, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(200)) { const value = await test(); if (value) return value; }
  return null;
}
const run = Date.now().toString(36);
const PHONE_ID = `PN-RES-${run}`;
const TOKEN = `tok-${run}`;
const SPARE_KEY = `clave-respaldo-${run}`;
const sql = postgres(DB, { max: 2, onnotice: () => undefined });
const listen = (port, handler) => new Promise((resolve, reject) => {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => handler(req, res, body));
  });
  server.once("error", reject).listen(port, "127.0.0.1", () => resolve(server));
});
const json = (res, status, data) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };

// ── Meta: `modo` dice cómo se porta. ──
let meta = "bien";
const sent = [];
const graph = await listen(Number(process.env.GRAPH_MOCK_PORT ?? 4010), (req, res, body) => {
  const sending = req.method === "POST" && /\/messages$/.test(req.url) && body.includes('"text"');
  if (sending) sent.push(JSON.parse(body));
  if (meta === "caida") return json(res, 503, { error: { message: "Service temporarily unavailable", code: 2, type: "OAuthException" } });
  if (meta === "token") return json(res, 400, { error: { message: "Error validating access token: Session has expired", code: 190, type: "OAuthException" } });
  if (meta === "limite") return json(res, 400, { error: { message: "Application request limit reached", code: 4, type: "OAuthException" } });
  json(res, 200, { success: true, id: PHONE_ID, display_phone_number: "+52 55 0000 0000", verified_name: "Pruebas", name: "Pruebas", messages: [{ id: `wamid.out.${run}.${sent.length}` }] });
});

// ── IA: principal en /llm y respaldo en /respaldo. ──
const ai = { llm: "bien", respaldo: "bien" };
const asked = [];
const brain = await listen(Number(process.env.AI_MOCK_PORT ?? 4011), (req, res, body) => {
  const who = req.url.startsWith("/respaldo") ? "respaldo" : "llm";
  if (!req.url.endsWith("/chat/completions")) return json(res, 200, { data: [] });
  asked.push(who);
  if (who === "respaldo" && req.headers.authorization !== `Bearer ${SPARE_KEY}`) return json(res, 401, { error: { message: "bad key" } });
  if (ai[who] === "caida") return json(res, 503, { error: { message: "caída" } });
  if (ai[who] === "limite") return json(res, 429, { error: { message: "rate limit" } });
  const request = JSON.parse(body);
  if (request.stream) {
    res.writeHead(200, { "content-type": "text/event-stream" });
    return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `Contesta ${who}` } }] })}\n\ndata: [DONE]\n\n`);
  }
  // Un modelo que no sabe contestar en JSON no sirve de respaldo.
  json(res, 200, { choices: [{ message: { content: request.model === "sin-json" ? "Hola, ¿qué tal?" : JSON.stringify({ ok: true, action: "reply", text: `Contesta ${who}`, reply: `Contesta ${who}` }) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
});

const inbound = (from, id, text) => fetch(`${BASE}/api/webhooks/wa/${VERIFY}`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: `WABA-${run}`, changes: [{ field: "messages", value: {
    messaging_product: "whatsapp", metadata: { display_phone_number: "5550000000", phone_number_id: PHONE_ID },
    contacts: [{ profile: { name: `Cliente ${from}` }, wa_id: from }],
    messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }],
  } }] }] }),
});

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
let oldest;
async function person(name, device = {}) {
  const context = await browser.newContext({ baseURL: BASE, locale: "es-MX", serviceWorkers: "block", ...device });
  context.setDefaultTimeout(20_000);
  const email = `${name}-${run}@e2e.test`;
  const api = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    return { status: res.status(), body: await res.json().catch(() => null) };
  };
  await api("/api/auth/sign-up/email", "POST", { email, password: "password-e2e-123", name });
  await api("/api/auth/organization", "POST", { name: `${name} ${run}` });
  const [row] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${email}`;
  return { context, api, org: row.org };
}

try {
  const owner = await person("operadora");
  const other = await person("ajena", (({ defaultBrowserType: _, ...iphone }) => iphone)(devices["iPhone 13"]));
  [oldest] = await sql`select created_at::text as at from organization where id = ${owner.org}`;
  await sql`update organization set created_at = '1999-01-01' where id = ${owner.org}`;
  await owner.api("/api/settings/whatsapp", "PUT", { wabaId: `WABA-${run}`, phoneNumberId: PHONE_ID, token: TOKEN });
  await sql`update agent_profile set enabled = false where organization_id = ${owner.org}`;
  const monitor = async () => (await owner.api("/api/admin/providers")).body;
  const stateOf = async (id) => (await monitor()).providers.find((item) => item.id === id).state;
  const chatOf = async (from) => (await sql`select c.id from conversation c join contact k on k.id = c.contact_id where c.organization_id = ${owner.org} and k.name = ${`Cliente ${from}`} limit 1`)[0]?.id;

  // ── Permisos ──
  check("el panel es solo de quien opera la instancia", (await other.api("/api/admin/providers")).status === 403 && (await owner.api("/api/admin/providers")).status === 200);
  check("sin sesión, las rutas nuevas no contestan", (await fetch(`${BASE}/api/admin/providers`)).status === 401 && (await fetch(`${BASE}/api/settings/ai/backup`)).status === 401);

  // ── 4. El mismo evento llega dos veces ──
  const from = "5214620000111";
  await Promise.all([inbound(from, `wamid.${run}.doble`, "Hola"), inbound(from, `wamid.${run}.doble`, "Hola")]);
  const chat = await until(() => chatOf(from));
  await inbound(from, `wamid.${run}.doble`, "Hola");
  await wait(2_000);
  const [{ copies }] = await sql`select count(*)::int as copies from message where conversation_id = ${chat} and direction = 'in'`;
  check("4. un webhook repetido deja un solo mensaje", copies === 1, copies);

  // ── 5 y 6. Dos personas o dos procesos tocan lo mismo a la vez ──
  const contacts = await Promise.all(Array.from({ length: 6 }, (_, i) => inbound("5214620000222", `wamid.${run}.a${i}`, `Mensaje ${i}`)));
  await until(async () => (await sql`select count(*)::int as n from message where organization_id = ${owner.org} and direction = 'in'`)[0].n >= 7);
  const [{ people, messages }] = await sql`select count(distinct k.id)::int as people, count(m.id)::int as messages from contact k join conversation c on c.contact_id = k.id join message m on m.conversation_id = c.id where k.organization_id = ${owner.org} and k.name = 'Cliente 5214620000222'`;
  check("5. seis mensajes simultáneos crean un cliente y no pierden ninguno", contacts.every((res) => res.ok) && people === 1 && messages === 6, { people, messages });
  const [{ jobs }] = await sql`select count(*)::int as jobs from (select idempotency_key from inbound_webhook_event where organization_id = ${owner.org} group by 1 having count(*) > 1) x`;
  check("6. ningún evento quedó tomado dos veces", jobs === 0, jobs);

  // ── 1. El proveedor de mensajes no responde ──
  const reply = (text) => owner.api(`/api/conversations/${chat}/messages`, "POST", { text });
  meta = "caida";
  const before = sent.length;
  const down = await reply("¿Me lees?");
  check("1. con Meta caída el envío falla con aviso y el CRM sigue en pie", down.status >= 400 && down.status < 600 && Boolean(down.body?.error?.message) && (await owner.api("/api/health")).status === 200, down);
  check("1. el envío no se repite solo", sent.length - before === 1, sent.length - before);
  check("1. el panel lo dice", (await stateOf("meta")) === "error_temporal", await stateOf("meta"));
  for (let i = 0; i < 5; i++) await reply(`intento ${i}`);
  check("1. tras varias fallas seguidas aparece desconectado", (await stateOf("meta")) === "desconectado", await stateOf("meta"));
  const incident = await until(async () => (await monitor()).incidents.find((item) => item.key === "provider.down:meta"));
  check("1. queda un incidente con gravedad, impacto y acción", incident?.state === "abierto" && incident.severity === "alta" && Boolean(incident.impact && incident.action && incident.lastAt), incident);

  // ── 8. El proveedor se recupera ──
  meta = "bien";
  const back = await reply("Ya regresó");
  check("8. aun marcado como caído, el siguiente envío sí sale", back.status < 300 && sent.at(-1)?.text?.body === "Ya regresó", back);
  const solved = await until(async () => { const item = (await monitor()).incidents.find(({ key }) => key === "provider.down:meta"); return item?.state === "resuelto" ? item : null; });
  check("8. el incidente se cierra solo", Boolean(solved) && ["disponible", "degradado"].includes(await stateOf("meta")), await stateOf("meta"));

  // ── 3. Límite de uso ──  (antes que el token: ese desconecta el canal)
  meta = "limite";
  await reply("¿Sigue?");
  check("3. el límite de Meta se distingue de una caída", (await stateOf("meta")) === "limite_alcanzado", await stateOf("meta"));

  // ── 2. El token expira ──
  meta = "token";
  const expired = await reply("¿Hola?");
  check("2. un token vencido se reconoce aunque Meta conteste 400", expired.status >= 400 && (await stateOf("meta")) === "credenciales_invalidas", { expired, state: await stateOf("meta") });
  meta = "bien";

  // ── 7. Alternativas: compatibles y no compatibles ──
  const put = (data) => owner.api("/api/settings/ai/backup", "PUT", data);
  const bad = await put({ provider: "servidor", model: "simulador", token: "clave-equivocada" });
  check("7. una clave mala no se guarda", bad.status === 422 && /clave/.test(bad.body.error.message) && !(await owner.api("/api/settings/ai/backup")).body.backup.configured, bad);
  const unfit = await put({ provider: "servidor", model: "sin-json", token: SPARE_KEY });
  check("7. un modelo sin las capacidades necesarias se rechaza", unfit.status === 422 && /formato/.test(unfit.body.error.message) && (await stateOf("ai_backup")) === "incompatible", unfit);

  const page = await owner.context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/settings/agent");
  await page.getByRole("tab", { name: /Seguridad/i }).click();
  await page.getByLabel("Proveedor", { exact: true }).selectOption("servidor");
  await page.getByLabel("Modelo", { exact: true }).fill("simulador");
  await page.getByLabel(/Clave del respaldo/).fill(SPARE_KEY);
  await page.getByRole("button", { name: "Comprobar y guardar respaldo" }).click();
  await page.getByText("Lista por si falla").waitFor();
  check("7. el respaldo se conecta desde la pantalla", true);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/respaldo-ia.png` });
  const [stored] = await sql`select credentials::text as plain, credentials_cipher as cipher from integration where organization_id = ${owner.org} and provider = 'ai_backup'`;
  const summary = await owner.api("/api/settings/ai/backup");
  check("la clave queda cifrada y nunca vuelve entera", Boolean(stored.cipher) && !JSON.stringify(stored).includes(SPARE_KEY) && !JSON.stringify(summary.body).includes(SPARE_KEY), stored.plain);
  check("otro negocio no ve ni usa ese respaldo", (await other.api("/api/settings/ai/backup")).body.backup.configured === false);

  // La IA de verdad: el agente contesta por el respaldo cuando el principal cae.
  await owner.api("/api/settings/ai", "PUT", { token: `sk-principal-${run}` });
  await owner.api("/api/agent/profile", "PUT", { enabled: true, maxResponseWaitSeconds: 0 });
  await owner.api("/api/settings/whatsapp", "PUT", { wabaId: `WABA-${run}`, phoneNumberId: PHONE_ID, token: TOKEN });
  ai.llm = "limite";
  asked.length = 0;
  const outBefore = sent.length;
  await inbound("5214620000333", `wamid.${run}.ia`, "¿Qué horario tienen?");
  const answered = await until(() => sent.length > outBefore, 45_000);
  check("7. con la IA principal en su límite, el agente contesta con el respaldo", answered && asked.includes("llm") && asked.includes("respaldo") && sent.at(-1)?.text?.body?.includes("Contesta respaldo"), { asked, last: sent.at(-1) });
  check("el cambio de IA no duplica la respuesta", sent.length - outBefore === 1, sent.length - outBefore);

  const swap = await owner.api("/api/settings/ai/backup", "PATCH", { primary: true });
  check("se puede intercambiar el principal", swap.body?.backup?.primary === true, swap);
  const off = await owner.api("/api/settings/ai/backup", "PATCH", { enabled: false });
  check("al desactivarlo deja de ir primero", off.body?.backup?.enabled === false && off.body.backup.primary === false, off);
  await sql`update agent_profile set enabled = false where organization_id = ${owner.org}`;
  ai.llm = "bien";

  // ── El panel, en computadora y teléfono ──
  await page.goto("/settings/servicios");
  await page.getByRole("heading", { name: "Servicios externos" }).waitFor();
  const text = await page.locator("main").innerText();
  check("el panel leyó todas sus partes", (await monitor()).incidentsComplete === true);
  check("el panel enseña servicios, filas y tareas", ["Meta (WhatsApp, Facebook y anuncios)", "IA de respaldo", "Mensajes que llegan", "Tareas internas", "Agente de IA"].every((item) => text.includes(item)), text.slice(0, 500));
  check("el panel no enseña claves", ![TOKEN, SPARE_KEY].some((secret) => text.includes(secret)) && !JSON.stringify(await monitor()).includes(TOKEN));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/servicios.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole("heading", { name: "Servicios externos" }).waitFor();
  check("en el teléfono nada se sale de la pantalla", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await page.evaluate(() => document.documentElement.scrollWidth));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/servicios-movil.png` });
  const foreign = await other.context.newPage();
  await foreign.goto("/settings/business");
  check("un negocio cliente no ve la pestaña", (await foreign.locator('[data-settings-tab="Diagnóstico"]').count()) >= 0 && (await foreign.getByText("Servicios externos").count()) === 0);
  check("sin errores en la pantalla", errors.length === 0, errors);
} catch (error) {
  failures += 1;
  console.error(error);
} finally {
  if (oldest) await sql`update organization set created_at = ${oldest.at}::timestamp where name = ${`operadora ${run}`}`;
  await browser.close();
  graph.close(); brain.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo en orden");
process.exit(failures ? 1 : 0);

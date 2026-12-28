/**
 * Segundo y tercer mensaje del asistente, y texto propio de los avisos.
 * Graph de mentira en el 4010; las esperas se adelantan moviendo las fechas en
 * la base local. Requiere FUNCIONES_NUEVAS=todas y ALLOW_SIGNUP=true.
 */
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const VERIFY = process.env.META_WEBHOOK_VERIFY_TOKEN;
const SHOTS = process.env.SHOTS;
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo contra localhost");
let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures += 1; console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (test, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const value = await test(); if (value) return value; await wait(500); } return null; };
const run = Date.now().toString(36);
const PHONE = `PN-SEG-${run}`;
const FROM = `521664${String(Date.now()).slice(-7)}`;
const sent = [];
const graph = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const body = raw.startsWith("{") ? JSON.parse(raw) : {};
    if (req.url.endsWith("/messages") && body.type === "text") sent.push(body.text.body);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(req.url.endsWith("/messages") ? { messages: [{ id: `wamid.s.${run}.${Math.random()}` }] } : { success: true, id: PHONE, display_phone_number: "+52 55 0000 0000", verified_name: "Pruebas", name: "Pruebas" }));
  });
});
await new Promise((resolve, reject) => graph.once("error", reject).listen(4010, "127.0.0.1", resolve));
const clientWrites = (id, text) => {
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: `WABA-${run}`, changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { display_phone_number: "55", phone_number_id: PHONE }, contacts: [{ profile: { name: "Ana López" }, wa_id: FROM }], messages: [{ from: FROM, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }] } }] }] });
  const secret = process.env.META_APP_SECRET;
  return fetch(`${BASE}/api/webhooks/wa/${VERIFY}`, { method: "POST", headers: { "content-type": "application/json", ...(secret ? { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` } : {}) }, body: raw });
};
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => undefined });
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const api = async (path, method = "GET", data) => { const res = await context.request.fetch(path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) }); return { status: res.status(), json: await res.json().catch(() => null) }; };
  const email = `seguimiento-${run}@e2e.test`;
  await api("/api/auth/sign-up/email", "POST", { email, password: "clave-de-prueba-1", name: "Dueña" });
  await api("/api/auth/organization", "POST", { name: `Seguimiento ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from "user" u join member m on m.user_id = u.id where u.email = ${email}`;
  await api("/api/settings/whatsapp", "PUT", { wabaId: `WABA-${run}`, phoneNumberId: PHONE, token: `t-${run}` });
  // La hora del negocio se pone donde sea mediodía, para no depender de cuándo corre la prueba.
  const zone = ["Etc/GMT-12", "Etc/GMT-9", "Etc/GMT-6", "Etc/GMT-3", "UTC", "Etc/GMT+3", "Etc/GMT+6", "Etc/GMT+9"].find((name) => { const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: name }).format(new Date())); return hour >= 10 && hour <= 18; });
  await sql`insert into calendar_settings (id, organization_id, weekly_hours, timezone) values (${`cal_${run}`}, ${org}, ${sql.json({})}, ${zone})`;

  // ── Se configura desde el teléfono ──
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/settings/agent");
  await page.getByRole("tab", { name: "Capacidades" }).tap();
  const card = page.locator("[data-follow-ups]");
  await card.scrollIntoViewIfNeeded();
  const [second, third] = [card.locator("fieldset").nth(0), card.locator("fieldset").nth(1)];
  check("el tercero no se enciende sin el segundo", await third.locator('input[type="checkbox"]').isDisabled());
  await second.locator('input[type="checkbox"]').check();
  await third.locator('input[type="checkbox"]').check();
  await second.locator("textarea").fill("Hola {nombre}, ¿pudiste verla?");
  await third.locator("textarea").fill("Quedo al pendiente.");
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/seguimiento.png` });
  check("cabe en el teléfono", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const saved = page.waitForResponse((res) => res.url().endsWith("/api/agent/profile") && res.request().method() === "PUT");
  await card.getByRole("button", { name: "Guardar mensajes" }).click();
  check("se guarda", (await saved).status() === 200);
  await api("/api/agent/profile", "PUT", { enabled: true });
  check("dos esperas de más de un día se rechazan", (await api("/api/agent/profile", "PUT", { followUps: [{ enabled: true, text: "a", delayMinutes: 1000 }, { enabled: true, text: "b", delayMinutes: 1000 }] })).status === 422);

  // ── El cliente escribe, el asistente contesta y se hace silencio ──
  await clientWrites(`wamid.a.${run}`, "Hola, me interesa la casa");
  const chat = await until(async () => (await sql`select c.id from conversation c where c.organization_id = ${org}`)[0]?.id, 15_000);
  const silence = async (minutes) => {
    await sql`update message set created_at = created_at - ${`${minutes} minutes`}::interval where conversation_id = ${chat}`;
    await sql`update conversation set last_inbound_at = last_inbound_at - ${`${minutes} minutes`}::interval, ai_enabled = true, handoff_at = null where id = ${chat}`;
    await sql`update automation_execution set created_at = created_at - ${`${minutes} minutes`}::interval where conversation_id = ${chat}`;
  };
  await sql`insert into message (id, organization_id, conversation_id, direction, type, text, status, ai_generated, created_at) values (${`m_${run}`}, ${org}, ${chat}, 'out', 'text', 'Claro, ¿cuándo quieres verla?', 'sent', true, now() at time zone 'UTC')`;
  await silence(30);
  await wait(66_000);
  check("antes de tiempo no manda nada", sent.length === 0, sent);
  await silence(31);
  await until(async () => sent.length > 0, 75_000);
  check("manda el segundo con su nombre", sent.length === 1 && sent[0] === "Hola Ana, ¿pudiste verla?", sent);
  await silence(361);
  await until(async () => sent.length > 1, 75_000);
  check("después manda el tercero", sent.length === 2 && sent[1] === "Quedo al pendiente.", sent);
  await silence(400);
  await wait(66_000);
  check("y ya no insiste", sent.length === 2, sent);

  // ── Si el cliente contesta empieza de nuevo; con una persona atendiendo, no sale ──
  await clientWrites(`wamid.b.${run}`, "Sí, me gustó");
  await wait(4_000);
  await sql`insert into message (id, organization_id, conversation_id, direction, type, text, status, ai_generated, created_at) values (${`m2_${run}`}, ${org}, ${chat}, 'out', 'text', 'Perfecto', 'sent', true, now() at time zone 'UTC')`;
  await silence(61);
  await sql`update conversation set handoff_at = now() at time zone 'UTC' where id = ${chat}`;
  await wait(66_000);
  check("si lo atiende una persona no sale", sent.length === 2, sent);

  // ── Texto propio de un aviso ──
  const rules = (await api("/api/settings/notifications")).json?.rules ?? (await api("/api/settings/notifications/rules")).json?.rules ?? [];
  const rule = rules.find((item) => item.systemKey === "supply.low");
  await page.goto("/settings/notifications");
  await page.getByText("Insumo por terminarse").first().waitFor();
  const { id, systemKey, scope, summary, organizationId, createdBy, updatedBy, createdAt, updatedAt, ...input } = rule;
  check("la regla acepta texto propio", (await api(`/api/settings/notifications/rules/${id}`, "PUT", { ...input, titleText: "Compra {nombre}", bodyText: "{detalle}. Pide a tu proveedor" })).status < 300);
  const supply = await api("/api/modulo-insumos", "POST", { name: "Harina", unit: "kg", unitPriceCents: 2600, minimumQuantity: 2, openingQuantity: 9 });
  await wait(2_000);
  await api(`/api/modulo-insumos/insumos/${supply.json.insumo.id}`, "PATCH", { targetQuantity: 1 });
  const alert = await until(async () => (await api("/api/notifications?limit=20")).json?.notifications?.find((item) => item.title.includes("Harina")), 15_000);
  check("el aviso sale con ese texto", alert?.title === "Compra Harina" && alert.body === "Quedan 1 kg y el mínimo es 2. Pide a tu proveedor", alert);
  check("sin errores de JavaScript", errors.length === 0, errors);
} catch (error) {
  failures += 1;
  console.error(error);
} finally {
  await browser.close();
  await sql.end();
  graph.close();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

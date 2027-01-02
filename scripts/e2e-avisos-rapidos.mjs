/**
 * Avisos al momento: un mensaje nuevo suena en la campana y en el celular en
 * segundos, no en la revisión de cada minuto. Requiere NOTIFICATIONS,
 * FUNCIONES_NUEVAS=push y PUSH_TRUSTED_HOSTS=127.0.0.1 en la app.
 */
import { createECDH, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL;
const VERIFY = process.env.META_WEBHOOK_VERIFY_TOKEN;
const local = (url) => ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-avisos-rapidos solo corre contra localhost y una base local");
if (!VERIFY) throw new Error("Falta META_WEBHOOK_VERIFY_TOKEN");
/** Holgado para GitHub Actions; lo normal son unos tres segundos. */
const SOON_MS = 8_000;

let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures += 1; console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Milisegundos hasta que se cumple, o null. */
async function timed(test, ms) {
  const start = Date.now();
  while (Date.now() - start < ms) { if (await test()) return Date.now() - start; await wait(100); }
  return null;
}
const run = Date.now().toString(36);
const PHONE_ID = `PN-RAPIDO-${run}`;
const sql = postgres(DB, { max: 1, onnotice: () => undefined });

// Una sola puerta de mentira para Meta y para el servicio de avisos del celular.
const pushes = [];
const listen = (port, handler) => new Promise((resolve, reject) => { const server = createServer(handler); server.once("error", reject).listen(port, "127.0.0.1", () => resolve(server)); });
const graph = await listen(Number(process.env.GRAPH_MOCK_PORT ?? 4010), (req, res) => {
  req.resume();
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ success: true, id: PHONE_ID, display_phone_number: "+52 55 0000 0000", verified_name: "Pruebas", name: "Pruebas" }));
});
const pushService = await listen(Number(process.env.PUSH_MOCK_PORT ?? 4012), (req, res) => {
  req.resume();
  pushes.push({ at: Date.now(), urgency: req.headers.urgency });
  res.writeHead(201).end();
});

let count = 0;
async function clientWrites(from) {
  const res = await fetch(`${BASE}/api/webhooks/wa/${VERIFY}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: `WABA-${run}`, changes: [{ field: "messages", value: {
      messaging_product: "whatsapp", metadata: { display_phone_number: "5550000000", phone_number_id: PHONE_ID },
      contacts: [{ profile: { name: `Cliente ${from}` }, wa_id: from }],
      messages: [{ from, id: `wamid.${run}.${++count}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "¿Sigue disponible?" } }],
    } }] }] }),
  });
  if (!res.ok) throw new Error(`webhook ${res.status}`);
}

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const context = await browser.newContext({ baseURL: BASE, locale: "es-MX", viewport: { width: 1280, height: 800 } });
  const api = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    const json = await res.json().catch(() => null);
    if (res.status() >= 400) throw new Error(`${method} ${path}: ${res.status()} ${JSON.stringify(json)}`);
    return json;
  };
  await api("/api/auth/sign-up/email", "POST", { email: `rapido-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña Rápida" });
  await api("/api/auth/organization", "POST", { name: `Rápido ${run}` });
  await api("/api/settings/whatsapp", "PUT", { wabaId: `WABA-${run}`, phoneNumberId: PHONE_ID, token: `tok-${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${`rapido-${run}@e2e.test`}`;
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  await api("/api/notifications/push", "POST", { endpoint: `http://127.0.0.1:${process.env.PUSH_MOCK_PORT ?? 4012}/tel-${run}`, keys: { p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") } });

  const { rules } = await api("/api/settings/notifications/rules");
  check("«Mensaje nuevo» nace sin espera", rules.find((rule) => rule.systemKey === "conversation.message")?.thresholdMinutes === 0, rules.find((rule) => rule.systemKey === "conversation.message"));
  const alerts = async () => (await sql`select subject_id from notification where organization_id = ${org} and event_type = 'conversation.message'`).map((row) => row.subject_id);
  const chat = async (from) => (await sql`select c.id from conversation c join contact k on k.id = c.contact_id where c.organization_id = ${org} and k.name = ${`Cliente ${from}`} limit 1`)[0]?.id;

  // ── Sin IA: campana y celular en segundos, sin recargar ──
  await sql`update agent_profile set enabled = false where organization_id = ${org}`;
  const page = await context.newPage();
  await page.goto("/contacts");
  await page.getByRole("button", { name: /^Notificaciones$/ }).waitFor();
  await wait(1_500);
  const sentAt = Date.now();
  await clientWrites("5214620000001");
  const bell = await timed(() => page.getByRole("button", { name: /Notificaciones: \d+ sin leer/ }).isVisible(), SOON_MS);
  check(`la campana avisa al momento (${bell} ms)`, bell !== null, await alerts());
  await timed(async () => pushes.length > 0, SOON_MS);
  check(`el celular recibe el aviso al momento (${pushes[0] ? pushes[0].at - sentAt : "nunca"} ms)`, pushes[0] && pushes[0].at - sentAt < SOON_MS, pushes);
  check("va con prioridad alta para despertar al teléfono", pushes[0]?.urgency === "high", pushes[0]);

  // ── Quien tiene el chat abierto no recibe aviso ──
  const first = await chat("5214620000001");
  await sql`delete from notification where organization_id = ${org}`;
  await sql`delete from alert_rule_state where organization_id = ${org}`;
  await page.goto("/inbox");
  await page.getByText("Cliente 5214620000001").first().click();
  await page.getByText("¿Sigue disponible?").last().waitFor();
  await wait(1_500);
  await clientWrites("5214620000001");
  await wait(6_000);
  check("con el chat abierto no avisa de lo que ya se está leyendo", !(await alerts()).includes(first), await alerts());

  // ── Con IA: primero le toca a Markitos ──
  await page.goto("/contacts");
  await sql`update agent_profile set enabled = true where organization_id = ${org}`;
  const before = Date.now();
  await clientWrites("5214620000002");
  await wait(10_000);
  const second = await chat("5214620000002");
  check("si la IA va a contestar, no interrumpe de inmediato", second && !(await alerts()).includes(second), await alerts());
  await timed(async () => (await alerts()).includes(second), 40_000);
  check(`si la IA no contesta, avisa a una persona (${Date.now() - before} ms)`, (await alerts()).includes(second) && Date.now() - before < 38_000, await alerts());
  await wait(3_000);
  check("nadie recibe el mismo aviso dos veces", new Set(await alerts()).size === (await alerts()).length, await alerts());

  // ── La IA se apaga en una conversación: «Seguimiento humano a …» cada vez ──
  const followUps = async () => sql`select title, href, subject_id from notification where organization_id = ${org} and event_type = 'conversation.handoff' order by created_at`;
  const soon = (total) => timed(async () => (await followUps()).length >= total, SOON_MS);
  await sql`delete from alert_rule_state where organization_id = ${org}`;
  pushes.length = 0;
  await page.goto("/inbox");
  await page.getByText("Cliente 5214620000001").first().click();
  const toggle = page.getByRole("switch", { name: "IA en esta conversación" });
  await toggle.waitFor();
  const flip = async (on) => { await toggle.click(); return timed(async () => (await toggle.getAttribute("aria-checked")) === String(on), SOON_MS); };
  await flip(false);
  const manual = await soon(1);
  check(`apagar la IA avisa «Seguimiento humano a …» (${manual} ms)`, manual !== null && (await followUps())[0].title === "Seguimiento humano a Cliente 5214620000001" && (await followUps())[0].subject_id === first, await followUps());
  check("también suena en el celular", (await timed(async () => pushes.length > 0, SOON_MS)) !== null, pushes);
  await api(`/api/conversations/${first}`, "PATCH", { aiEnabled: false });
  await wait(4_000);
  check("si ya estaba apagada no se repite", (await followUps()).length === 1, await followUps());
  await flip(true);
  await flip(false);
  check("apagarla otra vez vuelve a avisar, sin espera", (await soon(2)) !== null, await followUps());

  // El dueño responde desde su teléfono: la IA se pausa sola y también avisa.
  await flip(true);
  const echo = await fetch(`${BASE}/api/webhooks/wa/${VERIFY}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: `WABA-${run}`, changes: [{ field: "smb_message_echoes", value: {
      messaging_product: "whatsapp", metadata: { display_phone_number: "5550000000", phone_number_id: PHONE_ID },
      message_echoes: [{ from: "5550000000", to: "5214620000001", id: `wamid.${run}.eco`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Yo te atiendo" } }],
    } }] }] }),
  });
  check("responder desde el teléfono también avisa", echo.ok && (await soon(3)) !== null, await followUps());
  const [paused] = await sql`select ai_enabled, handoff_reason from conversation where id = ${first}`;
  check("y la IA queda en pausa", paused.ai_enabled === false && paused.handoff_reason === "manual_reply", paused);
  // Se espera a ver la pausa en pantalla: si no, el clic apagaría en vez de encender.
  check("la pantalla muestra la pausa sola", (await timed(async () => (await toggle.getAttribute("aria-checked")) === "false", SOON_MS)) !== null, await toggle.getAttribute("aria-checked"));
  await flip(true);
  await wait(3_000);
  const [resumed] = await sql`select ai_enabled, handoff_at from conversation where id = ${first}`;
  check("un solo movimiento del interruptor la vuelve a encender", resumed.ai_enabled === true && resumed.handoff_at === null && (await toggle.getAttribute("aria-checked")) === "true", resumed);
  check("encenderla no avisa", (await followUps()).length === 3, await followUps());
  await page.screenshot({ path: `${process.env.SHOTS ?? "/tmp"}/seguimiento-humano.png` });
} catch (error) {
  failures += 1;
  console.log("FAIL el recorrido se detuvo:", error instanceof Error ? error.message : error);
} finally {
  await browser.close();
  await sql.end();
  graph.close();
  pushService.close();
}
console.log(failures === 0 ? "\nTodo bien" : `\n${failures} fallos`);
process.exit(failures === 0 ? 0 : 1);

/**
 * Programar un mensaje desde la ficha con la ventana de 24 h cerrada: sale a su
 * hora por Messenger con la etiqueta de agente humano, igual que «Enviar
 * propiedades». Las campañas siguen esperando y nada se adelanta.
 */
import { createServer } from "node:http";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL;
const VERIFY = process.env.META_WEBHOOK_VERIFY_TOKEN;
const local = (url) => ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-programar-mensaje solo corre contra localhost y una base local");
if (!VERIFY) throw new Error("Falta META_WEBHOOK_VERIFY_TOKEN");

let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures += 1; console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(test, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const value = await test(); if (value) return value; await wait(200); }
  return null;
}
const run = Date.now().toString(36);
const PAGE = `page-prog-${run}`;
const sql = postgres(DB, { max: 1, onnotice: () => undefined });

// Meta de mentira: guarda lo que el CRM manda.
const sent = [];
const graph = await new Promise((resolve, reject) => {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const body = (() => { try { return JSON.parse(raw); } catch { return null; } })();
      if (body?.message) sent.push(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ success: true, id: PAGE, name: "Pruebas", message_id: `m_out_${run}_${sent.length}`, recipient_id: body?.recipient?.id }));
    });
  });
  server.once("error", reject).listen(Number(process.env.GRAPH_MOCK_PORT ?? 4010), "127.0.0.1", () => resolve(server));
});

let mid = 0;
async function writes(psid, text = "¿Sigue disponible?", at = Date.now()) {
  const res = await fetch(`${BASE}/api/webhooks/messenger/${VERIFY}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ object: "page", entry: [{ id: PAGE, time: Date.now(), messaging: [{ sender: { id: psid }, recipient: { id: PAGE }, timestamp: at, message: { mid: `m_in_${run}_${++mid}`, text } }] }] }),
  });
  if (!res.ok) throw new Error(`webhook ${res.status}`);
}

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const context = await browser.newContext({ baseURL: BASE, locale: "es-MX", timezoneId: "America/Tijuana", viewport: { width: 390, height: 844 } });
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const api = async (...args) => { const r = await call(...args); if (r.status >= 400) throw new Error(`${args[1] ?? "GET"} ${args[0]}: ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
  await api("/api/auth/sign-up/email", "POST", { email: `prog-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" });
  await api("/api/auth/organization", "POST", { name: `Programar ${run}` });
  await api("/api/settings/messenger", "PUT", { source: "meta", pageId: PAGE, token: `tok-${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${`prog-${run}@e2e.test`}`;
  await sql`update agent_profile set enabled = false where organization_id = ${org}`;

  const person = async (psid, name) => {
    await writes(psid);
    const row = await until(async () => (await sql`select k.id, c.id as chat from contact k join conversation c on c.contact_id = k.id where k.organization_id = ${org} and c.last_message_at is not null and k.wa_identity like ${`%${psid}%`} limit 1`)[0]);
    if (!row) throw new Error(`No entró el mensaje de ${psid}`);
    await sql`update contact set name = ${name} where id = ${row.id}`;
    return { ...row, name };
  };
  const silent = (who, hours) => sql`update conversation set last_inbound_at = now() at time zone 'utc' - ${hours} * interval '1 hour' where id = ${who.chat}`;
  const ana = await person(`psid-ana-${run}`, "Ana Prueba");
  const beto = await person(`psid-beto-${run}`, "Beto Prueba");
  await silent(ana, 72);
  await silent(beto, 72);
  const rowOf = async (who, name) => (await sql`select r.status, r.scheduled_at, r.campaign_id, r.error_message from broadcast_recipient r join broadcast_campaign c on c.id = r.campaign_id where r.contact_id = ${who.id} and (${name ?? null}::text is null or c.name = ${name ?? null}) order by r.created_at desc limit 1`)[0];
  /** Adelanta el reloj de un envío: su hora pasa a ser ahora. */
  const due = async (campaign) => {
    await sql`update broadcast_campaign set scheduled_at = now() at time zone 'utc' - interval '1 second' where id = ${campaign}`;
    await sql`update broadcast_recipient set scheduled_at = now() at time zone 'utc' - interval '1 second' where campaign_id = ${campaign}`;
  };

  // ── Desde el teléfono, con 3 días de silencio ──
  const page = await context.newPage();
  const open = async (who) => {
    await page.goto(`/contacts?contact=${who.id}`);
    await page.getByRole("button", { name: /^Programar/ }).click();
    return page.getByRole("dialog", { name: `Programar mensaje a ${who.name}` });
  };
  const day = (offset) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Tijuana" }).format(new Date(Date.now() + offset * 86_400_000));
  let dialog = await open(ana);
  await dialog.getByLabel("Mensaje", { exact: true }).fill("Hola Ana, ¿agendamos la visita?");
  check("la fecha mínima es la de aquí, no la de UTC", [day(0), day(300_000 / 86_400_000)].includes(await dialog.getByLabel("Fecha").getAttribute("min")), await dialog.getByLabel("Fecha").getAttribute("min"));
  await dialog.getByLabel("Hora").fill("18:20");
  await dialog.getByLabel("Fecha").fill(day(10));
  await dialog.getByText(/Messenger acepta mensajes hasta el/).waitFor();
  check("pasados 7 días avisa hasta cuándo se puede", true);
  await dialog.getByLabel("Fecha").fill(day(1));
  await dialog.getByText("Se enviará a esa hora por Messenger.").waitFor();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/programar.png` });
  await dialog.getByRole("button", { name: "Programar", exact: true }).click();
  const done = page.getByRole("dialog", { name: "Mensaje programado" });
  await done.waitFor();
  const text = await done.innerText();
  check("confirma sin decir que espera y con un solo punto", /6:20 p\.\s?m\.(?!\.)/.test(text) && !/en cuanto/.test(text), text);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/confirmado.png` });
  const anaRow = await rowOf(ana);
  check("guarda la hora elegida, en la hora de aquí", new Intl.DateTimeFormat("en-GB", { timeZone: "America/Tijuana", hour: "2-digit", minute: "2-digit" }).format(new Date(`${anaRow.scheduled_at.toISOString().slice(0, 19)}Z`)) === "18:20", anaRow);
  check("queda en cola, no en espera", anaRow.status === "queued", anaRow);

  await wait(4_000);
  check("no sale antes de su hora", sent.length === 0, sent);
  await due(anaRow.campaign_id);
  const out = await until(() => sent.find((body) => body.recipient?.id === `psid-ana-${run}`));
  check("sale a su hora con la etiqueta de agente humano", out?.messaging_type === "MESSAGE_TAG" && out?.tag === "HUMAN_AGENT" && out?.message?.text === "Hola Ana, ¿agendamos la visita?", out);
  check("queda como enviado", await until(async () => (await rowOf(ana)).status === "sent"), await rowOf(ana));
  const thread = await api(`/api/conversations/${ana.chat}/messages`);
  check("y se ve en la Bandeja", thread.messages?.some((m) => m.direction === "out" && m.text === "Hola Ana, ¿agendamos la visita?"), thread);

  check("la respuesta dice que fue programado", thread.messages?.find((m) => m.direction === "out")?.scheduled === true && thread.messages?.find((m) => m.direction === "in")?.scheduled === false, thread);

  // ── Una campaña para varios nunca usa esa etiqueta ──
  const mass = await api("/api/broadcasts", "POST", { name: `Masiva ${run}`, channel: "messenger", messageText: "Promoción", filters: { contactIds: [ana.id, beto.id] }, scheduledAt: new Date(Date.now() + 3_600_000).toISOString() });
  const before = sent.length;
  await due(mass.campaign.id);
  await until(async () => (await sql`select count(*)::int n from broadcast_recipient where campaign_id = ${mass.campaign.id} and error_code = 'window_closed'`)[0].n === 2);
  const states = (await sql`select status from broadcast_recipient where campaign_id = ${mass.campaign.id}`).map((r) => r.status);
  check("la campaña masiva sigue esperando", sent.length === before && states.every((s) => s === "waiting_window"), { states, sent: sent.slice(before) });
  await sql`update broadcast_campaign set status = 'paused' where id = ${mass.campaign.id}`;

  // ── Más de 7 días: espera, y si el cliente escribe antes no se adelanta ──
  await silent(beto, 9 * 24);
  const late = await api("/api/broadcasts", "POST", { name: `Tarde ${run}`, channel: "messenger", messageText: "Seguimos en contacto", filters: { contactIds: [beto.id] }, scheduledAt: new Date(Date.now() + 86_400_000).toISOString() });
  check("con más de 7 días queda en espera", late.campaign.waitingCount === 1, late);
  await writes(`psid-beto-${run}`);
  await until(async () => (await sql`select last_inbound_at > now() at time zone 'utc' - interval '1 minute' as ok from conversation where id = ${beto.chat}`)[0].ok);
  // La Bandeja abierta mientras sale: la marca debe llegar sin recargar.
  const bubble = (text) => page.locator("[data-message-thread] > div > div").filter({ hasText: text });
  await page.goto(`/inbox?contact=${beto.id}`);
  await bubble("¿Sigue disponible?").first().waitFor();
  await wait(5_000);
  check("si el cliente escribe antes, no se adelanta la hora", !sent.some((body) => body.message?.text === "Seguimos en contacto"), sent);
  await due(late.campaign.id);
  const lateOut = await until(() => sent.find((body) => body.message?.text === "Seguimos en contacto"));
  check("sale a su hora, ya sin etiqueta", lateOut && !lateOut.tag, lateOut);

  const mark = (text) => bubble(text).getByRole("img", { name: "Programado" });
  check("el chat lo marca con el calendario en vivo", await mark("Seguimos en contacto").waitFor({ timeout: 10_000 }).then(() => true, () => false));
  check("solo el icono, sin la palabra", !(await bubble("Seguimos en contacto").innerText()).includes("Programado"));
  await api(`/api/conversations/${beto.chat}/messages`, "POST", { text: "Escrito a mano" });
  await bubble("Escrito a mano").waitFor();
  check("lo escrito a mano no lleva la marca", (await mark("Escrito a mano").count()) === 0);

  // ── Meta entrega tarde un mensaje: va en el lugar de su hora ──
  await writes(`psid-beto-${run}`, "Llegué tarde", Date.now() - 60_000);
  await bubble("Llegué tarde").waitFor();
  const inOrder = async () => { const all = await page.locator("[data-message-thread]").innerText(); return all.indexOf("Llegué tarde") < all.indexOf("Escrito a mano"); };
  check("un mensaje atrasado se acomoda por su hora", await inOrder());
  await page.reload();
  await bubble("Llegué tarde").waitFor();
  check("y al recargar sigue en su lugar, con la marca puesta", (await inOrder()) && (await mark("Seguimos en contacto").count()) === 1);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/chat.png` });

  // ── Sin chat en la Bandeja ──
  const nobody = await api("/api/contacts", "POST", { name: "Sin Chat", phone: "+526641234567" });
  const nobodyId = nobody.contact?.id ?? nobody.id;
  const refused = await call("/api/broadcasts", "POST", { name: "x", channel: "whatsapp", messageText: "Hola", filters: { contactIds: [nobodyId] }, scheduledAt: new Date(Date.now() + 3_600_000).toISOString() });
  check("sin chat se rechaza en vez de fingir que se programó", refused.status === 422 && refused.json?.error?.code === "no_conversation", refused);
  dialog = await open({ id: nobodyId, name: "Sin Chat" });
  await dialog.getByText(/todavía no tiene un chat en la Bandeja/).waitFor();
  check("y la ventana lo explica con el botón apagado", await dialog.getByRole("button", { name: "Programar", exact: true }).isDisabled());
} catch (error) {
  failures += 1;
  console.log(`FAIL el recorrido se detuvo → ${error?.stack ?? error}`);
} finally {
  await browser.close();
  graph.close();
  await sql.end();
}
if (failures) { console.log(`\n${failures} comprobaciones fallaron`); process.exit(1); }
console.log("\nTodo en orden");

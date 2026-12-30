/**
 * Qué puede hacer la IA de Inicio: el propietario enciende, apaga o pide permiso
 * por función, y lo delicado no ocurre hasta pulsar «Hacer».
 *
 * Levanta su IA (4011) y su Meta (4010) simuladas. La app debe llevar
 * OPENROUTER_BASE_URL=http://127.0.0.1:4011/llm, META_GRAPH_BASE_URL=http://127.0.0.1:4010,
 * CHANNELS con messenger, ALLOW_SIGNUP=true y FUNCIONES_NUEVAS=todas.
 */
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import { chromium } from "playwright";
import { sinAccesosRapidos } from "./lib/accesos-rapidos.mjs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const VERIFY = process.env.META_WEBHOOK_VERIFY_TOKEN;
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-asistente-funciones solo corre contra localhost y una base local");
if (!VERIFY) throw new Error("Falta META_WEBHOOK_VERIFY_TOKEN");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures += 1; console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`); };
async function until(test, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const value = await test(); if (value) return value; await new Promise((resolve) => setTimeout(resolve, 200)); }
  return null;
}
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const PAGE = `page-asis-${run}`;
const sql = postgres(DB, { max: 1, onnotice: () => undefined });

/** Lo que contesta el modelo. */
let reply = {};
const ai = createServer((req, res) => {
  req.resume().on("end", () => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify(reply) }, finish_reason: "stop" }] }));
  });
});
await new Promise((resolve, reject) => ai.once("error", reject).listen(Number(process.env.COPILOTO_AI_PORT ?? 4011), "127.0.0.1", resolve));

/** Meta de mentira: guarda lo que de verdad sale hacia un cliente. */
const sent = [];
let metaDown = false;
const graph = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const body = (() => { try { return JSON.parse(raw); } catch { return null; } })();
    res.setHeader("content-type", "application/json");
    if (body?.message && metaDown) { res.statusCode = 400; res.end(JSON.stringify({ error: { message: "caída simulada", code: 100 } })); return; }
    if (body?.message) sent.push(body.message.text ?? "");
    res.end(JSON.stringify({ success: true, id: PAGE, name: "Pruebas", attachment_id: `att_${run}`, message_id: `m_asis_${run}_${sent.length}`, recipient_id: body?.recipient?.id }));
  });
});
await new Promise((resolve, reject) => graph.once("error", reject).listen(Number(process.env.GRAPH_MOCK_PORT ?? 4010), "127.0.0.1", resolve));

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
async function person(email, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", timezoneId: "America/Tijuana", viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  context.setDefaultTimeout(20_000);
  await sinAccesosRapidos(context);
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const must = async (...args) => {
    const res = await call(...args);
    if (res.status >= 400) throw new Error(`${args[1] ?? "GET"} ${args[0]}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  const order = async (message, answer, mode = "actuar") => { reply = answer; return must("/api/inicio/command", "POST", { mode, message }); };
  const decide = (id, decision) => call(`/api/inicio/acciones/${id}`, "POST", { decision });
  return { context, call, must, order, decide, email };
}

try {
  const owner = await person(`duena-asis-${run}@e2e.test`);
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name: "Dueña" });
  await owner.must("/api/auth/organization", "POST", { name: `Asistente ${run}` });
  await owner.must("/api/settings/ai", "PUT", { token: "clave-simulada-123" });
  await owner.must("/api/settings/messenger", "PUT", { source: "meta", pageId: PAGE, token: `tok-${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${owner.email}`;
  await sql`update agent_profile set enabled = false where organization_id = ${org}`;
  const maria = await person(`maria-asis-${run}@e2e.test`, { width: 390, height: 844 });
  const pedro = await person(`pedro-asis-${run}@e2e.test`);
  for (const [who, name] of [[maria, "Maria"], [pedro, "Pedro"]]) {
    await owner.must("/api/settings/team", "POST", { name, email: who.email, password: PASSWORD, role: "member" });
    await who.must("/api/auth/sign-in/email", "POST", { email: who.email, password: PASSWORD });
  }
  const [{ id: mariaId }] = await sql`select id from "user" where email = ${maria.email}`;

  // Laura escribe por Messenger y queda a cargo de Maria.
  await fetch(`${BASE}/api/webhooks/messenger/${VERIFY}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ object: "page", entry: [{ id: PAGE, time: Date.now(), messaging: [{ sender: { id: `psid-${run}` }, recipient: { id: PAGE }, timestamp: Date.now(), message: { mid: `m_in_${run}`, text: "Hola" } }] }] }),
  });
  const laura = await until(async () => (await sql`select k.id, c.id as chat from contact k join conversation c on c.contact_id = k.id where k.organization_id = ${org} and c.last_message_at is not null limit 1`)[0]);
  if (!laura) throw new Error("No entró el mensaje de Laura");
  await sql`update contact set name = 'Laura Méndez', assigned_user_id = ${mariaId} where id = ${laura.id}`;
  await owner.must("/api/catalog", "POST", { name: "Casa Refugio", price: 250000, currency: "MXN", tipo: "producto" });
  const notes = async () => (await owner.must(`/api/contacts/${laura.id}/notes`)).notes.length;
  const set = (capability, level) => owner.call("/api/settings/assistant", "PUT", { capability, level });

  // ── Quién decide y hasta dónde ──
  const { levels } = await owner.must("/api/settings/assistant");
  check("nace pidiendo permiso para escribir y cotizar", levels.mensajes === "propone" && levels.cotizaciones === "propone" && levels.notas_ficha === "sola", levels);
  check("un asesor no ve ni cambia los niveles", (await maria.call("/api/settings/assistant")).status === 403 && (await maria.call("/api/settings/assistant", "PUT", { capability: "tareas", level: "apagada" })).status === 403);
  check("nadie sube una función sobre su tope", (await set("mensajes", "sola")).status === 422);
  check("una función inventada no existe", (await set("constructor", "sola")).status === 422);

  // ── Pedir permiso, aceptar una sola vez ──
  const say = { action: "enviar_mensaje", contacto: "Laura Méndez", mensaje: "Ya está listo tu contrato" };
  const asked = await maria.order("dile a Laura Méndez que ya está listo su contrato", say);
  check("escribir a un cliente espera permiso", asked.proposal?.status === "propuesta" && asked.proposal.summary.includes("Ya está listo tu contrato") && sent.length === 0, { asked, sent });
  check("otra persona no puede aceptar lo que no pidió", (await pedro.decide(asked.proposal.id, "hacer")).status === 404 && (await owner.decide(asked.proposal.id, "hacer")).status === 404 && sent.length === 0);
  const twice = await Promise.all([maria.decide(asked.proposal.id, "hacer"), maria.decide(asked.proposal.id, "hacer"), maria.decide(asked.proposal.id, "hacer")]);
  const after = await maria.decide(asked.proposal.id, "hacer");
  check("tres toques a la vez mandan un solo mensaje", sent.length === 1 && after.json.proposal.status === "hecha", { sent, twice: twice.map((r) => r.json), after });
  check("lo hecho ya no se descarta", (await maria.decide(asked.proposal.id, "descartar")).json.proposal.status === "hecha");

  const dropped = await maria.order("dile a Laura Méndez que ya está listo su contrato", say);
  await maria.decide(dropped.proposal.id, "descartar");
  check("lo descartado ya no se puede hacer", (await maria.decide(dropped.proposal.id, "hacer")).json.proposal.status === "descartada" && sent.length === 1, sent);

  // ── Lo que cambió mientras esperaba ──
  const late = await maria.order("dile a Laura Méndez que ya está listo su contrato", say);
  await set("mensajes", "apagada");
  const blocked = await maria.decide(late.proposal.id, "hacer");
  check("apagar la función detiene lo que esperaba permiso", blocked.json.proposal.status === "fallida" && /apagada/.test(blocked.json.proposal.result) && sent.length === 1, blocked);
  const off = await maria.order("dile a Laura Méndez que ya está listo su contrato", say);
  check("apagada, no se hace aunque el modelo la pida", !off.proposal && /apagada/.test(off.response) && sent.length === 1, off);
  await set("mensajes", "propone");

  const moved = await maria.order("dile a Laura Méndez que ya está listo su contrato", say);
  await sql`update contact set assigned_user_id = null where id = ${laura.id}`;
  const lostAccess = await maria.decide(moved.proposal.id, "hacer");
  check("si el cliente ya no es suyo, no se manda", lostAccess.json.proposal.status === "fallida" && sent.length === 1, lostAccess);
  await sql`update contact set assigned_user_id = ${mariaId} where id = ${laura.id}`;

  const old = await maria.order("dile a Laura Méndez que ya está listo su contrato", say);
  await sql`update assistant_action set expires_at = now() at time zone 'utc' - interval '1 minute' where id = ${old.proposal.id}`;
  check("un permiso de ayer ya no vale", (await maria.decide(old.proposal.id, "hacer")).json.proposal.status === "vencida" && sent.length === 1, sent);

  metaDown = true;
  const broken = await maria.order("dile a Laura Méndez que ya está listo su contrato", say);
  const failed = await maria.decide(broken.proposal.id, "hacer");
  metaDown = false;
  check("si el envío falla lo dice, no contesta «listo»", failed.json.proposal.status === "fallida" && failed.json.proposal.result, failed);

  // ── Cotización: el precio aprobado es el que vale ──
  const quote = { action: "crear_cotizacion", contacto: "Laura Méndez", producto: "Casa Refugio", cantidad: 1 };
  const priced = await owner.order("cotiza Casa Refugio a Laura Méndez", quote);
  await sql`update catalog_product set price = 990000 where organization_id = ${org}`;
  const changed = await owner.decide(priced.proposal.id, "hacer");
  const quotes = async () => Number((await sql`select count(*) from quote where organization_id = ${org}`)[0].count);
  check("si el precio cambió, no cotiza con otro", /\$2,500/.test(priced.proposal.summary) && changed.json.proposal.status === "fallida" && (await quotes()) === 0, { priced, changed });
  const good = await owner.order("cotiza Casa Refugio a Laura Méndez", quote);
  const quoted = await owner.decide(good.proposal.id, "hacer");
  check("con permiso crea y envía la cotización por su canal", quoted.json.proposal.status === "hecha" && /enviada/.test(quoted.json.proposal.result) && (await quotes()) === 1, quoted);

  // ── Los tres niveles de una misma función ──
  const note = { action: "agregar_nota", contacto: "Laura Méndez", nota: "busca en Otay" };
  const base = await notes();
  const alone = await maria.order("agrega nota a Laura Méndez: busca en Otay", note);
  check("«Lo hace sola» guarda la nota", !alone.proposal && (await notes()) === base + 1, alone);
  await set("notas_ficha", "propone");
  const waiting = await maria.order("agrega nota a Laura Méndez: busca en Otay", note);
  check("«Pide permiso» espera", waiting.proposal && (await notes()) === base + 1, waiting);
  await set("notas_ficha", "apagada");
  const never = await maria.order("agrega nota a Laura Méndez: busca en Otay", note);
  check("«Apagada» no la guarda", !never.proposal && (await notes()) === base + 1, never);
  await set("consultar", "apagada");
  const chat = await maria.call("/api/copilot/chat", "POST", { message: "¿qué clientes tengo?" });
  check("también se apagan las consultas", chat.status === 403 && /apagada/.test(chat.json.error.message), chat);
  await set("consultar", "sola");
  await set("notas_ficha", "sola");

  // ── Pipeline: ganar no es avanzar, y perder pide motivo ──
  const stages = await sql`select id, name, kind from pipeline_stage where organization_id = ${org} and pipeline = 'prospectos' order by position`;
  if (!(await sql`select 1 from lead where contact_id = ${laura.id} and is_primary`).length) await owner.must("/api/pipeline/leads", "POST", { contactId: laura.id });
  const stageOfLaura = async () => (await sql`select s.name, s.kind from lead l join pipeline_stage s on s.id = l.stage_id where l.contact_id = ${laura.id} and l.is_primary`)[0];
  const current = (await stageOfLaura()).name;
  const next = stages.find((stage) => stage.kind === "open" && stage.name !== current);
  const to = (stage) => owner.order(`mueve a Laura Méndez a ${stage.name}`, { action: "mover_etapa", contacto: "Laura Méndez", etapa: stage.name });
  await to(next);
  check("avanza de etapa sola", (await stageOfLaura()).name === next.name, await stageOfLaura());
  const wonStage = stages.find((stage) => stage.kind === "won");
  const lostStage = stages.find((stage) => stage.kind === "lost");
  const lost = await to(lostStage);
  check("perder pide el motivo en el Pipeline", !lost.proposal && /motivo/.test(lost.response) && (await stageOfLaura()).name === next.name, lost);
  const won = await to(wonStage);
  check("ganar siempre pide permiso", won.proposal && (await stageOfLaura()).name === next.name, won);
  await owner.decide(won.proposal.id, "hacer");
  check("y con permiso se gana", (await stageOfLaura()).kind === "won", await stageOfLaura());

  // ── En la pantalla ──
  const phone = await maria.context.newPage();
  await phone.goto("/inicio");
  reply = say;
  await phone.getByLabel("Mensaje para el agente").fill("dile a Laura Méndez que ya está listo su contrato");
  const before = sent.length;
  await phone.getByRole("button", { name: "Enviar", exact: true }).click();
  const card = phone.locator("[data-proposal]");
  await card.getByRole("button", { name: "Hacer", exact: true }).waitFor();
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/permiso-telefono.png` });
  const fits = await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  check("la tarjeta cabe en el teléfono y aún no manda nada", fits && sent.length === before);
  await card.getByRole("button", { name: "Hacer", exact: true }).click();
  await card.getByText("Mensaje enviado a Laura Méndez.").waitFor();
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/hecho-telefono.png` });
  check("«Hacer» lo manda y enseña el resultado", sent.length === before + 1 && (await card.getByRole("button").count()) === 0);
  const [talk] = (await maria.must("/api/copilot/conversations")).conversations;
  const saved = (await maria.must(`/api/copilot/conversations/${talk.id}`)).messages;
  check("al reabrir la conversación la tarjeta sigue ahí, ya hecha", saved.some((item) => item.proposal?.status === "hecha"), saved);

  const desk = await owner.context.newPage();
  await desk.goto("/settings/agent");
  await desk.getByRole("tab", { name: "Capacidades" }).click();
  const panel = desk.locator("[data-assistant]");
  await panel.getByText("Qué puede hacer la IA de Inicio").waitFor();
  const options = await panel.getByLabel("Escribir a clientes").locator("option").allInnerTexts();
  check("la pantalla no ofrece mandar mensajes sin permiso", options.join() === "Apagada,Pide permiso", options);
  if (SHOTS) { await desk.setViewportSize({ width: 1440, height: 2000 }); await panel.screenshot({ path: `${SHOTS}/ajustes.png` }); }
  await panel.getByLabel("Crear tareas").selectOption("apagada");
  await until(async () => (await owner.must("/api/settings/assistant")).levels.tareas === "apagada", 5_000);
  const task = await owner.order("crea tarea Llamar al notario", { tipo: "tarea", nombre: "Llamar al notario" }, "crear");
  check("apagar desde Ajustes aplica al momento", /apagada/.test(task.response), task);

  // ── Constancia y separación entre negocios ──
  const audit = await sql`select actor_name, detail from audit_event where organization_id = ${org} and detail like 'Con la IA de Inicio%'`;
  check("queda en el registro de actividad quién lo pidió", audit.some((row) => row.actor_name === "Maria") && audit.some((row) => row.actor_name === "Dueña"), audit);
  const other = await person(`otra-asis-${run}@e2e.test`);
  await other.must("/api/auth/sign-up/email", "POST", { email: other.email, password: PASSWORD, name: "Otra" });
  await other.must("/api/auth/organization", "POST", { name: `Ajeno ${run}` });
  check("otro negocio no hereda niveles ni alcanza propuestas", (await other.must("/api/settings/assistant")).levels.tareas === "sola" && (await other.decide(waiting.proposal.id, "hacer")).status === 404);
} finally {
  await browser.close();
  await sql.end();
  ai.close();
  graph.close();
}
console.log(failures ? `${failures} fallas` : "Funciones del asistente: todo verde");
process.exit(failures ? 1 : 0);

/**
 * E2E de Configuración → Agente: cada campo y cada interruptor se cambia como
 * lo haría el dueño y se comprueba su efecto en lo que el cliente recibe.
 *
 * El proveedor de IA lo hace este mismo guion en el puerto 3999: así se ve el
 * prompt exacto que sale de la app y se decide qué acción devuelve el modelo.
 *
 * La app debe correr en localhost con WA_MOCK_ENABLED=true, ALLOW_SIGNUP=true,
 * META_GRAPH_BASE_URL → wa-mock y OPENROUTER_BASE_URL=http://localhost:3999.
 */
import { createServer } from "node:http";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-agent-config solo puede ejecutarse contra localhost");
}

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(probe, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await probe();
    if (value) return value;
    await sleep(200);
  }
  return null;
}

// ── Proveedor de IA de mentira ──
const llm = { calls: [], next: [], delayMs: 0 };
const provider = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (req.method === "GET") return res.end(JSON.stringify({ data: [] }));
  const { messages } = JSON.parse(raw);
  llm.calls.push({
    system: messages[0].content,
    user: messages.filter((m) => m.role === "user").map((m) => m.content),
    notes: messages.slice(1).filter((m) => m.role === "system").map((m) => m.content),
  });
  const action = llm.next.shift() ?? { action: "reply", text: `Respuesta ${llm.calls.length}` };
  if (llm.delayMs) await sleep(llm.delayMs);
  if (action.httpError) {
    res.statusCode = action.httpError;
    return res.end("caído");
  }
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(action) } }] }));
});
await new Promise((resolve) => provider.listen(3999, resolve));

// ── Sesión y canal ──
const jar = new Map();
async function api(path, method = "GET", data) {
  const res = await fetch(BASE + path, {
    method,
    headers: { origin: BASE, "content-type": "application/json", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  for (const item of res.headers.getSetCookie()) {
    const [pair] = item.split(";");
    jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
  }
  return { status: res.status, json: await res.json().catch(() => null) };
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};
const run = Date.now().toString(36);
const phoneNumberId = `PN-${run}`;
must("alta", await api("/api/auth/sign-up/email", "POST", { email: `agente-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" }));
must("negocio", await api("/api/auth/organization", "POST", { name: `Inmobiliaria ${run}` }));
must("whatsapp", await api("/api/settings/whatsapp", "PUT", { wabaId: `WABA-${run}`, phoneNumberId, token: "token-local-mock" }));
const save = async (patch) => must("perfil", await api("/api/agent/profile", "PUT", patch));
await save({ enabled: true, maxResponseWaitSeconds: 0 });

const stages = must("etapas", await api("/api/pipeline/stages?pipeline=prospectos")).stages;
const [first, second, third] = stages.filter((s) => s.kind !== "won" && s.kind !== "lost");
const won = stages.find((s) => s.kind === "won");
const lost = stages.find((s) => s.kind === "lost");

// ── Un cliente que escribe por WhatsApp ──
let serial = 0;
function customer(name) {
  const phone = `52166${String(Date.now()).slice(-6)}${String(serial++).padStart(2, "0")}`;
  const self = {
    name: `${name} ${run}`,
    say: async (text) => must("inbound", await api("/api/dev/wa-mock/inbound", "POST", {
      phoneNumberId, from: phone, name: self.name, text, waMessageId: `wamid.${run}.${serial++}`,
    })),
    conversation: () => until(async () =>
      (await api("/api/conversations")).json?.conversations?.find((c) => c.contact?.name === self.name)),
    replies: async () => {
      const { id } = await self.conversation();
      return (await api(`/api/conversations/${id}/messages`)).json.messages.filter((m) => m.direction === "out");
    },
    /** Espera a que existan `count` respuestas y las devuelve. */
    waitReplies: async (count = 1) => await until(async () => {
      const list = await self.replies();
      return list.length >= count ? list : null;
    }) ?? await self.replies(),
    detail: async () => must("detalle", await api(`/api/contacts/${(await self.conversation()).contact.id}`)),
    stageId: async () => {
      const contactId = (await self.conversation()).contact.id;
      const { leads } = must("tablero", await api("/api/pipeline/board?pipeline=prospectos"));
      return leads.find((lead) => lead.contact.id === contactId)?.stageId;
    },
  };
  return self;
}
const outbox = async () => must("outbox", await api("/api/dev/wa-mock/outbox")).outbox;
const lastCall = () => llm.calls.at(-1);

// ── La pantalla: guardar cada tarjeta sin perder lo demás ──
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await context.addCookies([...jar].map(([name, value]) => ({ name, value, url: BASE })));
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
await save({ pipelineKeywords: `hola → ${second.name}\nviejo → Etapa Fantasma` });
await page.goto(`${BASE}/settings/agent`);
await page.locator("#agent-name").waitFor({ timeout: 60_000 });
await page.fill("#agent-name", "Markitos");
await page.fill("#agent-tone", "Amable y profesional, de usted");
await page.fill("#agent-instructions", "Pregunta siempre zona y presupuesto.");
await page.fill("#agent-greeting", "Hola, soy Markitos de ARVEO.");
await page.fill("#biz-industry", "Inmobiliaria");
await page.fill("#biz-location", "Tijuana");
await page.fill("#biz-description", "Venta y renta de casas.");
const saved = () => page.waitForResponse((r) => r.url().endsWith("/api/agent/profile") && r.request().method() === "PUT");
await Promise.all([saved(), page.getByRole("button", { name: "Guardar información" }).click()]);
await sleep(500);
check("guardar una tarjeta no borra lo escrito en otra", await page.inputValue("#agent-tone") === "Amable y profesional, de usted");
await page.getByRole("tab", { name: "Capacidades" }).click();
await page.getByRole("tab", { name: "Identidad" }).click();
check("cambiar de pestaña no borra lo escrito", await page.inputValue("#agent-instructions") === "Pregunta siempre zona y presupuesto.");
check("avisa de reglas cuya etapa ya no existe", await page.locator("[data-agent-orphan-rules]").waitFor({ timeout: 10_000 }).then(() => true, () => false));
await page.getByRole("button", { name: "Quitar sin etapa" }).click();
await page.getByRole("button", { name: "Agregar regla" }).click();
await page.getByLabel("Regla de escalado 1", { exact: true }).fill("Escala si piden un crédito especial");
await page.getByRole("button", { name: "Agregar estado" }).click();
await page.getByLabel("Palabra clave 2").fill("quiero agendar");
check("un estado sin etapa bloquea el guardado", await page.getByRole("button", { name: "Guardar comportamiento" }).isDisabled());
await page.getByLabel("Estado destino 2").selectOption(third.name);
await Promise.all([saved(), page.getByRole("button", { name: "Guardar comportamiento" }).click()]);
let profile = must("perfil", await api("/api/agent/profile")).profile;
check("la pantalla guarda identidad, escalado y palabras clave",
  profile.name === "Markitos" && profile.escalationRules === "Escala si piden un crédito especial" &&
  profile.pipelineKeywords === `hola → ${second.name}\nquiero agendar → ${third.name}`, profile);

await page.getByRole("tab", { name: "Capacidades" }).click();
check("el idioma de respaldo solo se elige en automático", await page.locator("#agent-fallback-lang").isEnabled());
await page.selectOption("#agent-lang", "es");
check("…y se apaga con un idioma fijo", await page.locator("#agent-fallback-lang").isDisabled());
await page.getByLabel("Reaccionar con emoji").check();
await Promise.all([saved(), page.getByRole("button", { name: "Guardar respuesta" }).click()]);
await page.getByPlaceholder("Pregunta (p. ej. ¿Hacen envíos?)").fill("¿Cobran la asesoría?");
await page.getByPlaceholder("Respuesta", { exact: true }).fill("No, la asesoría es gratuita.");
await page.getByRole("button", { name: "Agregar P/R" }).click();
await page.getByText("No, la asesoría es gratuita.").waitFor();
await page.getByPlaceholder("Horarios, direcciones, políticas…").fill("Oficina en El Refugio.");
await page.getByRole("button", { name: "Agregar bloque" }).click();
await page.getByText("Oficina en El Refugio.").waitFor();
await page.getByRole("button", { name: "Agregar campo" }).click();
await page.locator("#ficha-label-5").fill("Recámaras");
await page.locator("#ficha-key-5").fill("recamaras");
await Promise.all([saved(), page.getByRole("button", { name: "Guardar campos" }).click()]);
for (const name of ["Actividad", "Seguridad"]) {
  await page.getByRole("tab", { name }).click();
  await page.getByText(name === "Actividad" ? "Respuestas por día" : "Límites activos").waitFor();
}
check("la pantalla no lanza errores", pageErrors.length === 0, pageErrors);
if (process.env.SHOT_DIR) {
  await page.getByRole("tab", { name: "Identidad" }).click();
  await page.screenshot({ path: `${process.env.SHOT_DIR}/agente-identidad.png` });
}
await browser.close();

// ── Todo lo configurado llega al modelo ──
const ana = customer("Ana");
llm.calls = [];
await ana.say("Buenas tardes");
let replies = await ana.waitReplies();
const prompt = lastCall()?.system ?? "";
for (const [campo, texto] of Object.entries({
  nombre: 'Eres "Markitos"', tono: "Tono: Amable y profesional", instrucciones: "Pregunta siempre zona",
  escalado: "crédito especial", saludo: "soy Markitos de ARVEO", industria: "Industria del negocio: Inmobiliaria",
  ubicación: "Ubicación del negocio: Tijuana", descripción: "Venta y renta de casas", conocimiento: "la asesoría es gratuita",
  "bloque libre": "Oficina en El Refugio", "campo de ficha": "recamaras (Recámaras)", idioma: "SIEMPRE en español",
  "solo información del negocio": "única fuente de verdad",
})) check(`llega al modelo: ${campo}`, prompt.includes(texto));
check("el agente responde al cliente", replies.length === 1 && replies[0].aiGenerated, replies);
const reaction = (await outbox()).find((e) => e.body?.type === "reaction");
check("reacciona con 👍 al mensaje", reaction?.body.reaction.emoji === "👍" && reaction.body.reaction.message_id.startsWith("wamid."), reaction);

// ── Espera: una ráfaga, una respuesta ──
await save({ maxResponseWaitSeconds: 4, reactWithEmoji: false });
const beto = customer("Beto");
llm.calls = [];
const start = Date.now();
await beto.say("Busco casa");
await sleep(1200);
await beto.say("de tres recámaras");
await beto.waitReplies();
const elapsed = Date.now() - start;
await sleep(3000);
replies = await beto.replies();
check("espera lo configurado antes de responder", elapsed >= 3900 && elapsed < 12_000, elapsed);
check("una ráfaga recibe UNA respuesta que leyó todo", replies.length === 1 && llm.calls.length === 1 && lastCall().user.length === 2, { replies: replies.length, calls: llm.calls.map((c) => c.user) });

// ── Lo que llega mientras el modelo piensa no se pierde ──
await save({ maxResponseWaitSeconds: 0 });
const caro = customer("Caro");
llm.calls = [];
llm.delayMs = 3000;
await caro.say("¿Tienen terrenos?");
await until(() => llm.calls.length === 1);
await caro.say("¿Y departamentos?");
llm.delayMs = 0;
replies = await caro.waitReplies(2);
await sleep(2500);
check("un mensaje a media respuesta también se contesta", (await caro.replies()).length === 2 && lastCall().user.includes("¿Y departamentos?"), llm.calls.map((c) => c.user));

// ── Proveedor caído: se recupera solo ──
const dora = customer("Dora");
llm.next = Array.from({ length: 6 }, () => ({ httpError: 503 }));
await dora.say("¿Siguen ahí?");
await until(() => llm.next.length < 6);
llm.next = [];
replies = await dora.waitReplies();
check("si la IA falla un momento, el turno se reintenta", replies.length === 1, replies);

// ── Palabras clave del pipeline ──
await save({ pipelineKeywords: [
  `hola → ${second.name}`, `me interesa → ${second.name}`, `tengo una cita. → ${third.name}`,
  `no me interesa → ${lost.name}`, `quiero contratar → ${won.name}`,
].join("\n") });
const eva = customer("Eva");
await eva.say("Hola");
await eva.waitReplies(1);
check("la palabra clave avanza el lead", await eva.stageId() === second.id, await eva.stageId());
await eva.say("Ya tengo una cita con ustedes");
await eva.waitReplies(2);
check("la puntuación de la regla no estorba", await eva.stageId() === third.id);
await eva.say("Hola de nuevo");
await eva.waitReplies(3);
check("un saludo no regresa el lead de etapa", await eva.stageId() === third.id);
llm.next = [{ action: "move_stage", stage: first.name, reply: "Seguimos" }];
await eva.say("Seguimos en contacto");
await eva.waitReplies(4);
check("el modelo tampoco lo regresa, pero sí contesta", await eva.stageId() === third.id && (await eva.replies()).some((m) => m.text === "Seguimos"));
llm.next = [{ action: "move_stage", stage: won.name, reply: "Felicidades" }];
await eva.say("Lo voy a pensar");
await eva.waitReplies(5);
check("el modelo no puede declarar una venta ganada", await eva.stageId() === third.id);
await eva.say("Listo, quiero contratar");
await eva.waitReplies(6);
check("una palabra clave del dueño sí cierra la venta", await eva.stageId() === won.id);
await eva.say("Ya no me interesa");
await eva.waitReplies(7);
check("una venta cerrada no la reabre el agente", await eva.stageId() === won.id);
const fer = customer("Fer");
await fer.say("Buen día");
await fer.waitReplies();
check("escribir sin activar una regla no mete a nadie al pipeline", await fer.stageId() === undefined);
await fer.say("La de Playas sí me interesa");
await fer.waitReplies(2);
check("una regla mete al pipeline a quien aún no estaba", await fer.stageId() === second.id, await fer.stageId());
await fer.say("La verdad no me interesa");
await fer.waitReplies(3);
check("«no me interesa» es perdido, no interesado", await fer.stageId() === lost.id, await fer.stageId());
check("el modelo sabe que el lead ya se movió", lastCall().notes.some((n) => n.includes(lost.name)));

// ── Reglas del agente, encendidas y apagadas ──
llm.next = [{ action: "update_lead", note: "Busca 3 recámaras", ficha: { recamaras: "3", inventado: "x" }, reply: "Anotado" }];
const gil = customer("Gil");
await gil.say("Necesito 3 recámaras");
await gil.waitReplies();
let detail = JSON.stringify(await gil.detail());
check("guarda en la ficha solo los campos configurados", detail.includes('"recamaras":"3"') && !detail.includes("inventado"), detail);

const casa = must("casa", await api("/api/catalog", "POST", { name: "Casa Refugio", tipo: "inmueble", price: 250_000_000 })).product;
llm.next = [{ action: "send_quote", item_id: casa.id }];
await gil.say("¿Qué casas tienes?");
replies = await gil.waitReplies(2);
check("envía la ficha del catálogo", replies.some((m) => m.text?.includes("Casa Refugio") && m.text.includes("2,500,000")), replies.map((m) => m.text));

const human = customer("Hugo");
await human.say("Quiero hablar con una persona");
replies = await human.waitReplies();
let conv = await human.conversation();
check("pedir una persona traspasa Y avisa al cliente", Boolean(conv.handoffAt) && replies.length === 1 && replies[0].text.includes("Te paso con una persona"), { conv, replies });

await save({ maxResponseWaitSeconds: 3 });
const ines = customer("Inés");
await ines.say("Quiero un asesor");
await sleep(300);
await ines.say("gracias");
await ines.waitReplies();
check("la petición de un asesor cuenta aunque no sea el último mensaje de la ráfaga", Boolean((await ines.conversation()).handoffAt));
await save({ maxResponseWaitSeconds: 0 });

const allOff = { captureLeadData: false, sendProductQuotes: false, handoffOnRequest: false, moveStageOnIntent: false, strictKnowledgeBase: false };
await save({ rules: allOff });
const iris = customer("Iris");
llm.next = [{ action: "update_lead", note: "n", ficha: { recamaras: "4" }, reply: "Ok" }];
await iris.say("Hola, quiero hablar con una persona");
replies = await iris.waitReplies();
conv = await iris.conversation();
detail = JSON.stringify(await iris.detail());
check("con las reglas apagadas no hay traspaso automático", !conv.handoffAt && replies[0]?.text === "Ok", replies);
check("…ni datos en la ficha", !detail.includes('"recamaras":"4"'));
check("…ni cambio de etapa", await iris.stageId() !== second.id);
check("…ni fichas, ni etapas, ni regla estricta en el prompt",
  !/send_quote|move_stage|única fuente de verdad/.test(lastCall().system));
llm.next = [{ action: "send_quote", item_id: casa.id, reply: "Un asesor te la envía" }];
await iris.say("Mándame la casa");
replies = await iris.waitReplies(2);
check("…ni fichas aunque el modelo insista", !replies.some((m) => m.text?.includes("Casa Refugio")), replies.map((m) => m.text));

// ── Idioma ──
await save({ responseLanguage: "en", rules: { ...allOff, handoffOnRequest: true } });
const jon = customer("Jon");
await jon.say("quiero un asesor");
replies = await jon.waitReplies();
check("el aviso de traspaso respeta el idioma fijado", replies[0]?.text.includes("someone on our team"), replies);
await save({ responseLanguage: "auto", fallbackLanguage: "pt" });
const kim = customer("Kim");
await kim.say("ok");
await kim.waitReplies();
check("automático usa el idioma de respaldo configurado", lastCall().system.includes("usas portugués"));

// ── Quién contesta: encendido, canal y conversaciones nuevas ──
const silent = async (name, patch, restore) => {
  await save(patch);
  const who = customer(name);
  llm.calls = [];
  await who.say("¿Hay alguien?");
  await sleep(3000);
  const count = (await who.replies()).length;
  await save(restore);
  return { who, ok: count === 0 && llm.calls.length === 0 };
};
check("apagado, el agente no contesta", (await silent("Leo", { enabled: false }, { enabled: true })).ok);
check("con el canal apagado, no contesta", (await silent("Mia", { disabledChannels: ["whatsapp"] }, { disabledChannels: [] })).ok);
await save({ activeInNewConversations: false });
const { who: noe, ok } = await silent("Noe", { activeInNewConversations: false }, { activeInNewConversations: false });
check("sin «conversaciones nuevas», espera al equipo", ok);
must("humano", await api(`/api/conversations/${(await noe.conversation()).id}/messages`, "POST", { text: "Hola, soy Laura" }));
await noe.say("Gracias Laura");
replies = await noe.waitReplies(2);
check("…y se suma cuando una persona ya habló", replies.some((m) => m.aiGenerated), replies);

// ── La demo de la ferretería no puede volver a pisar al agente ──
const demo = await api("/api/seed/demo", "POST");
check("la demo no se carga en un negocio en uso", demo.status >= 400, demo);
const otra = new Map(jar);
jar.clear();
must("alta 2", await api("/api/auth/sign-up/email", "POST", { email: `vacia-${run}@e2e.test`, password: "password-e2e-123", name: "Vacía" }));
must("negocio 2", await api("/api/auth/organization", "POST", { name: `Vacía ${run}` }));
await save({ tone: "Formal" });
check("…y con la bandeja vacía si el agente ya está configurado", (await api("/api/seed/demo", "POST")).status >= 400);
profile = must("perfil", await api("/api/agent/profile")).profile;
check("el tono del dueño sigue intacto", profile.tone === "Formal", profile);
jar.clear();
for (const [k, v] of otra) jar.set(k, v);

// ── Actividad ──
must("lab", await api("/api/lab/chat", "POST", { message: "hola laboratorio" }));
const ops = must("ops", await api("/api/dashboard/ops?period=7d"));
const total = must("conversaciones", await api("/api/conversations")).conversations;
let real = 0;
for (const c of total) real += (await api(`/api/conversations/${c.id}/messages`)).json.messages.filter((m) => m.aiGenerated && m.direction === "out" && m.status !== "failed").length;
check("Actividad cuenta lo enviado a clientes y no el Laboratorio", ops.agent.aiReplies24h === real, { ops: ops.agent.aiReplies24h, real });

provider.close();
console.log(failures ? `${failures} fallos` : "E2E Configuración → Agente: OK");
process.exit(failures ? 1 : 0);

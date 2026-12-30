/**
 * E2E de lo que la IA manda cuando un cliente pide propiedades: la «Descripción
 * para envío automático» con las amenidades y un cierre que pregunta lo que falta
 * saber, sin repetir lo que ya contestó. La respuesta de la IA la decide este
 * guion; se revisa lo que recibe el cliente y lo que se guarda en su ficha.
 *
 * La app debe arrancar con META_GRAPH_BASE_URL=http://127.0.0.1:4010,
 * OPENROUTER_BASE_URL=http://127.0.0.1:4011/llm y ALLOW_SIGNUP=true.
 */
import { createHmac } from "node:crypto";
import { createServer } from "node:http";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const VERIFY = process.env.META_WEBHOOK_VERIFY_TOKEN;
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-ia-inventario solo puede ejecutarse contra localhost");
if (!VERIFY) throw new Error("Falta META_WEBHOOK_VERIFY_TOKEN");

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 700)}`}`);
  if (!ok) failures += 1;
}
const run = Date.now().toString(36);
const PHONE_ID = `PN-IA-${run}`;
const sent = [];
const prompts = [];
let next = [];
const listen = (port, handle) => new Promise((resolve, reject) => {
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(handle(req, raw)));
  });
  server.once("error", reject).listen(port, "127.0.0.1", () => resolve(server));
});
const graph = await listen(4010, (req, raw) => {
  if (req.method === "POST" && req.url.endsWith("/messages")) {
    const body = JSON.parse(raw);
    if (body.status !== "read") { sent.push(body); return { messages: [{ id: `wamid.ia.${run}.${sent.length}` }] }; }
  }
  return { success: true, id: PHONE_ID, display_phone_number: "+52 55 0000 0000", verified_name: "Pruebas", name: "Pruebas" };
});
const brain = await listen(4011, (req, raw) => {
  if (req.method === "GET") return { data: [] };
  prompts.push(JSON.parse(raw).messages);
  return { choices: [{ message: { role: "assistant", content: JSON.stringify(next.shift() ?? { action: "reply", text: "ok" }) } }] };
});

const jar = new Map();
async function api(path, method = "GET", data) {
  const res = await fetch(BASE + path, { method, headers: { origin: BASE, "content-type": "application/json", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }, body: data && JSON.stringify(data) });
  for (const item of res.headers.getSetCookie()) { const pair = item.split(";")[0]; jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)); }
  return { status: res.status, json: await res.json().catch(() => null) };
}
const must = (label, res) => { if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`); return res.json; };

const FROM = `521664${String(Date.now()).slice(-7)}`;
let turn = 0;
/** El cliente escribe, la IA contesta con `action` y se espera a que deje de mandar. */
async function say(text, action, expected) {
  next = [action];
  const before = sent.length;
  turn += 1;
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: `WABA-${run}`, changes: [{ field: "messages", value: {
    messaging_product: "whatsapp", metadata: { display_phone_number: "5550000000", phone_number_id: PHONE_ID },
    contacts: [{ profile: { name: `Gil ${run}` }, wa_id: FROM }],
    messages: [{ from: FROM, id: `in.${run}.${turn}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }],
  } }] }] });
  const secret = process.env.META_APP_SECRET;
  await fetch(`${BASE}/api/webhooks/wa/${VERIFY}`, { method: "POST", body: raw, headers: { "content-type": "application/json", ...(secret ? { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` } : {}) } });
  const end = Date.now() + 25_000;
  while (Date.now() < end && sent.length - before < expected) await new Promise((resolve) => setTimeout(resolve, 200));
  await new Promise((resolve) => setTimeout(resolve, 1_200));
  return sent.slice(before).map((body) => body.text?.body ?? `[${body.type}]`);
}

try {
  let signup = await api("/api/auth/sign-up/email", "POST", { email: `ia-inv-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" });
  if (signup.status === 429) { await new Promise((resolve) => setTimeout(resolve, 11_000)); signup = await api("/api/auth/sign-up/email", "POST", { email: `ia-inv-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" }); }
  must("cuenta", signup);
  must("negocio", await api("/api/auth/organization", "POST", { name: `IA inventario ${run}` }));
  must("WhatsApp", await api("/api/settings/whatsapp", "PUT", { wabaId: `WABA-${run}`, phoneNumberId: PHONE_ID, token: `tok-${run}` }));
  must("clave de IA", await api("/api/settings/ai", "PUT", { token: `sk-${run}` }));
  must("agente", await api("/api/agent/profile", "PUT", { enabled: true, activeInNewConversations: true, maxResponseWaitSeconds: 0 }));
  const property = async (name, extra = {}) => must(name, await api("/api/catalog", "POST", {
    name, tipo: "inmueble", price: 170_000_000, description: "TEXTO LARGO INTERNO", ...extra,
    caracteristicas: { Operación: "Venta", Subtipo: "Casa", Recámaras: "2", Propietario: "DUEÑO PRIVADO", ...extra.caracteristicas },
  })).product.id;
  const sol = await property("Casa Sol", { shortDescription: "Casa de 2 pisos, lista para habitar", caracteristicas: { Amenidades: "Alberca, Seguridad 24/7" } });
  const luna = await property("Casa Luna", { shortDescription: "Casa con patio amplio" });
  const plain = await property("Casa Simple");

  const first = await say("Hola, busco casa en Playas, ¿qué tienen?", { action: "send_quote", item_ids: [sol, luna], ficha: { operacion: "Comprar", zona_interes: "Playas", inventado: "x" }, reply: "Claro, mira estas opciones:" }, 4);
  check("manda saludo, una ficha por propiedad y el cierre", first.length === 4 && first[0] === "Claro, mira estas opciones:", first);
  check("la ficha es la descripción para envío automático con sus amenidades", first[1] === "*Casa Sol*\nPrecio: $1,700,000.00\n\nCasa de 2 pisos, lista para habitar\n\nAmenidades:\n\n• Alberca\n• Seguridad 24/7", first[1]);
  check("sin amenidades no deja el título suelto", first[2] === "*Casa Luna*\nPrecio: $1,700,000.00\n\nCasa con patio amplio", first[2]);
  check("cierra con dos preguntas: cuál le gustó y cómo paga", /interesó más/.test(first[3]) && /Infonavit/.test(first[3]) && first[3].match(/•/g).length === 2, first[3]);
  check("no pregunta la zona, que ya la dijo", !/zona/.test(first[3]), first[3]);
  check("a la IA le llegan amenidades y no el propietario", JSON.stringify(prompts.at(-1)).includes("Amenidades: Alberca, Seguridad 24/7") && !JSON.stringify(prompts.at(-1)).includes("DUEÑO PRIVADO"));

  await say("La Sol, con Infonavit y hasta 2 millones", { action: "update_lead", note: "Paga con crédito", ficha: { propiedad_interes: "Casa Sol", forma_pago: "Con crédito", tipo_credito: "Infonavit", presupuesto: "2,000,000" }, reply: "Perfecto" }, 1);
  const contacts = must("contactos", await api(`/api/contacts?q=${encodeURIComponent(`Gil ${run}`)}`));
  const row = (contacts.contacts ?? contacts).find((item) => item.name === `Gil ${run}`);
  check("las respuestas quedan en la ficha, y solo lo previsto", row?.ficha?.zona_interes === "Playas" && row.ficha.tipo_credito === "Infonavit" && row.ficha.presupuesto === "2,000,000" && !("inventado" in row.ficha), row?.ficha);

  const again = await say("Pásame la Simple", { action: "send_quote", item_id: plain }, 2);
  check("sin descripción corta usa la larga", again[0] === "*Casa Simple*\nPrecio: $1,700,000.00\n\nTEXTO LARGO INTERNO", again[0]);
  check("pregunta solo lo que falta: para cuándo y qué día la visita", /¿Para cuándo la necesitas\?/.test(again[1] ?? "") && /visitarla/.test(again[1] ?? "") && !/pagar|presupuesto|zona/.test(again[1] ?? ""), again);
  check("la IA sabe lo que ya contestó", JSON.stringify(prompts.at(-1)).includes("DATOS QUE YA TIENES") && JSON.stringify(prompts.at(-1)).includes("tipo_credito: Infonavit"));
  const own = await say("¿Y la Luna?", { action: "send_quote", item_id: luna, question: "¿Te late verla el sábado?" }, 2);
  check("si la IA escribe su propio cierre, se manda ese", own.at(-1) === "¿Te late verla el sábado?" && own.length === 2, own);
  const quiet = await say("Mándamela otra vez", { action: "send_quote", item_id: luna }, 1);
  check("no repite preguntas que ya hizo", quiet.length === 1, quiet);
} catch (error) {
  check("el recorrido termina", false, error.stack ?? String(error));
} finally {
  graph.close(); brain.close();
}
console.log(failures ? `\n${failures} fallaron` : "\nTodo verde");
process.exit(failures ? 1 : 0);

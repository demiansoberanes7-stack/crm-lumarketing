/**
 * E2E de lo que un asesor NO debe ver ni tocar: deudas del negocio, tareas y
 * clientes ajenos, correo, cifras comerciales, automatizaciones, Laboratorio,
 * inventario ajeno y lo que lee un asistente de IA conectado con su cuenta.
 * También cubre fechas y montos de las deudas.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true y AGENDA=on.
 * Con DATABASE_URL además comprueba los flujos interrumpidos.
 */
import { createHash, randomBytes } from "node:crypto";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-permisos-asesor solo puede ejecutarse contra localhost");
}

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const PASSWORD = "password-e2e-123";
const run = Date.now().toString(36);
const emailOf = (name) => `${name}-${run}@e2e.test`;

function browserSession() {
  const jar = new Map();
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const call = async (path, method = "GET", data) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { origin: BASE, "content-type": "application/json", cookie: cookie() },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    for (const item of res.headers.getSetCookie()) {
      const [pair] = item.split(";");
      jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* CSV o PDF */ }
    return { status: res.status, text, json };
  };
  call.upload = async (path, form) => {
    const res = await fetch(BASE + path, { method: "POST", headers: { origin: BASE, cookie: cookie() }, body: form });
    const text = await res.text();
    return { status: res.status, text, json: JSON.parse(text) };
  };
  call.form = async (path, fields, headers = {}) => {
    const res = await fetch(BASE + path, { method: "POST", redirect: "manual", headers: { ...headers, origin: BASE, cookie: cookie() }, body: new URLSearchParams(fields) });
    return { status: res.status, location: res.headers.get("location"), text: await res.text() };
  };
  /** Canal en vivo: junta lo que llega hasta que se cierra. */
  call.live = async () => {
    const abort = new AbortController();
    const res = await fetch(`${BASE}/api/events`, { headers: { cookie: cookie() }, signal: abort.signal });
    const live = { status: res.status, text: "", close: () => abort.abort() };
    void (async () => {
      const decoder = new TextDecoder();
      for await (const chunk of res.body) live.text += decoder.decode(chunk, { stream: true });
    })().catch(() => undefined);
    return live;
  };
  return call;
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${res.text.slice(0, 300)}`);
  return res.json;
};

const owner = browserSession();
must("alta", await owner("/api/auth/sign-up/email", "POST", { email: emailOf("duena"), password: PASSWORD, name: "Dueña" }));
must("negocio", await owner("/api/auth/organization", "POST", { name: `Permisos ${run}` }));
for (const name of ["maria", "pedro"]) {
  must(name, await owner("/api/settings/team", "POST", { name, email: emailOf(name), password: PASSWORD, role: "member" }));
}
const { members } = must("miembros", await owner("/api/members"));
const userId = (name) => members.find((member) => member.email === emailOf(name)).userId;
const maria = browserSession();
must("maria", await maria("/api/auth/sign-in/email", "POST", { email: emailOf("maria"), password: PASSWORD }));

const contact = async (name, phone, assigned) =>
  must(name, await owner("/api/contacts", "POST", { name, phone, assignedUserId: userId(assigned) })).contact.id;
await contact("Cliente Mío", "6641230001", "maria");
const ajeno = await contact("AJENO Rogelio", "6641230002", "pedro");
must("propiedad", await owner("/api/catalog", "POST", { name: "AJENO Casa de Pedro", tipo: "inmueble", price: 250_000_000, assignedUserId: userId("pedro") }));
const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const tarea = (title, assigneeId) => owner("/api/tareas", "POST", { title, assigneeId, dueDate: `${day}T12:00:00.000Z` });
must("tarea de pedro", await tarea("AJENO llamar", userId("pedro")));
must("tarea de maria", await tarea("Tarea mía", userId("maria")));
const deuda = async (data) => must("deuda", await owner("/api/debts", "POST", { creditor: "AJENO Banco", concept: "AJENO hipoteca", ...data }));
await deuda({ originalAmount: 1_000_000, paymentAmount: 100_000, frequency: "monthly", nextPaymentDate: day });

// ── Lo que lee ──
let res = await maria(`/api/calendar/tasks?from=${day}&to=${day}`);
check("el calendario del asesor no enseña deudas ni tareas ajenas", res.status === 200 && !res.text.includes("AJENO"), res.text);
check("el calendario del asesor conserva sus tareas", res.text.includes("Tarea mía"), res.text);
res = await owner(`/api/calendar/tasks?from=${day}&to=${day}`);
check("la dueña sigue viendo deudas y todas las tareas", res.text.includes("hipoteca") && res.text.includes("AJENO llamar") && res.text.includes("Tarea mía"), res.text);
const segmento = { name: "Todos", entity: "contacts", match: "all", rules: [] };
res = await maria("/api/segments", "POST", segmento);
check("un segmento del asesor solo cuenta a sus clientes", res.json?.total === 1 && !res.text.includes("AJENO"), res.text);
res = await owner("/api/segments", "POST", segmento);
check("un segmento de la dueña cuenta a todos", res.json?.total === 2, res.text);
res = await maria("/api/catalog/export");
check("exportar inventario no incluye propiedades de otro asesor", res.status === 200 && !res.text.includes("AJENO"), res.text);
for (const path of ["/api/commercial", "/api/commercial/campaigns", "/api/commercial/marketplace-orders", "/api/google-ads/metrics", "/api/email-campaigns", "/api/email-campaigns/audience", "/api/automations/executions", "/api/automations/metrics", "/api/email/threads?accountId=x", "/api/email/messages?accountId=x"]) {
  res = await maria(path);
  check(`un asesor no abre ${path.split("?")[0]}`, res.status === 403, [res.status, res.text]);
  res = await owner(path);
  check(`la dueña sí abre ${path.split("?")[0]}`, res.status === 200, [res.status, res.text]);
}
res = await maria("/api/email/stats");
check("el contador de correo no falla ni cuenta para el asesor", res.status === 200 && res.json.unread === 0, res);

res = await maria("/api/contacts", "POST", { name: "Repetido", phone: "6641230002" });
check("un teléfono de otro asesor se rechaza sin decir de quién es", res.status === 409 && !res.text.includes("Rogelio") && !res.text.includes(ajeno), res.text);
res = await owner("/api/contacts", "POST", { name: "Repetido", phone: "6641230002" });
check("la dueña sí ve de quién es el teléfono repetido", res.status === 409 && res.json.contact?.id === ajeno, res.text);

// ── Borradores y abonos ──
res = await owner("/api/catalog", "POST", { name: "Casa a medias", tipo: "inmueble", price: 0, estado: "borrador" });
check("una propiedad se guarda como borrador", res.status === 201, res.text);
const cuenta = must("cuenta por cobrar", await owner("/api/finances/receivables", "POST", { concept: "Apartado", contactId: ajeno, totalAmount: 90_000 })).id;
must("abono", await owner("/api/charges", "POST", { chargeId: cuenta, monto: 10_000, metodo: "efectivo" }));
res = await owner("/api/finances/balance");
check("el abono a una cuenta dice quién pagó", res.json?.pagosRecientes?.[0]?.contactName === "AJENO Rogelio", res.text);

// ── Lo que cambia ──
const flujo = { id: `flow_${run}`, name: "Pirata", enabled: true, nodes: [{ id: "n1", type: "trigger", subtype: "message", label: "Inicio", x: 0, y: 0 }], edges: [] };
for (const [label, path, method, data] of [
  ["guarda automatizaciones", "/api/automation-flows", "PUT", flujo],
  ["borra automatizaciones", `/api/automation-flows?id=${flujo.id}`, "DELETE"],
  ["manda campañas de correo", "/api/email-campaigns", "POST", {}],
  ["corre el Laboratorio", "/api/lab/runs", "POST"],
  ["escribe en el conocimiento de la IA", "/api/lab/suggestions/apply", "POST", {}],
  ["oculta remitentes de correo", "/api/prospects/dismiss", "POST", { email: "alguien@e2e.test" }],
  ["manda correos del negocio", "/api/email/messages", "POST", {}],
]) {
  res = await maria(path, method, data);
  check(`un asesor no ${label}`, res.status === 403, [res.status, res.text]);
}
res = await maria("/api/prospects/dismiss", "POST", { contactId: ajeno });
check("un asesor no descarta al prospecto de otro", res.status === 404, res);

// ── Expedientes ──
const expediente = must("expediente", await owner("/api/expedientes", "POST", { title: "Venta Núñez" })).id;
const form = new FormData();
form.set("file", new File(["%PDF-1.4 prueba"], "Escritura Pe\u0301rez Núñez.pdf", { type: "application/pdf" }));
form.set("scope", "expediente");
form.set("ownerId", expediente);
res = await owner.upload("/api/expedientes/documentos", form);
must("subir pdf", res);
const [documento] = must("documentos", await owner(`/api/expedientes/documentos?scope=expediente&ownerId=${expediente}`)).documents;
check("el PDF conserva sus acentos", documento.name === "Escritura Pérez Núñez.pdf", documento.name);
res = await owner(`/api/expedientes/documentos/${documento.id}`);
check("y se puede abrir", res.status === 200 && res.text.startsWith("%PDF"), res.status);
must("borrar expediente", await owner(`/api/expedientes/${expediente}`, "DELETE"));
check("borrar el expediente retira el documento", (await owner(`/api/expedientes/documentos/${documento.id}`)).status === 404, null);

// ── Deudas ──
const nueva = await deuda({ creditor: "Fin de mes", concept: "Día 31", originalAmount: 300_000, paymentAmount: 100_000, frequency: "monthly", nextPaymentDate: "2027-01-31", paymentDay: 31 });
const debtOf = async (concept) => must("deudas", await owner("/api/debts")).debts.find((debt) => debt.concept === concept);
const pagar = async (id, amount, key) => owner(`/api/debts/${id}/payments`, "POST", { amount, method: "transferencia", requestId: `${run}-${key}-0000000000` });
const fin = await debtOf("Día 31");
must("abono 1", await pagar(fin.id, 100_000, "a"));
check("una deuda del 31 pasa al 28 de febrero", (await debtOf("Día 31")).nextPaymentDate === "2027-02-28", nueva);
must("abono 2", await pagar(fin.id, 100_000, "b"));
check("y vuelve al 31 de marzo", (await debtOf("Día 31")).nextPaymentDate === "2027-03-31", await debtOf("Día 31"));
await deuda({ concept: "Terreno grande", originalAmount: 5_000_000_000, paymentAmount: 3_000_000_000, frequency: "monthly", nextPaymentDate: day });
must("abono grande", await pagar((await debtOf("Terreno grande")).id, 3_000_000_000, "c"));
res = await owner("/api/debts");
check("abonar 30 millones no rompe la lista de deudas", res.status === 200 && res.json.debts.find((debt) => debt.concept === "Terreno grande")?.paidAmount === 3_000_000_000, res.text);
const gasto = must("gastos", await owner("/api/expenses")).expenses?.find((expense) => expense.monto === 3_000_000_000);
res = await owner(`/api/expenses?id=${gasto?.id}`, "DELETE");
check("borrar un abono devuelve el saldo", res.status === 200, res.text);

// ── Asistentes de IA (MCP) ──
const mcpClient = "https://chatgpt.com/oauth/client.json";
const mcpRedirect = "https://chatgpt.com/connector_platform_oauth_redirect";
const verifier = randomBytes(32).toString("base64url");
// Los permisos detallados, que abren las herramientas con las que se busca lo ajeno.
const detailed = ["profile", "contacts", "pipeline", "quotes", "catalog", "metrics", "conversations", "email", "settings"].map((name) => `crm.${name}.read`);
const authorizeUrl = `/oauth/authorize?${new URLSearchParams({
  client_id: mcpClient, redirect_uri: mcpRedirect, response_type: "code", state: "e2e", scope: detailed.join(" "),
  resource: `${BASE}/mcp`, code_challenge_method: "S256",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
})}`;
const decide = (session, decision, site = "same-origin") => session.form(authorizeUrl, [["decision", decision], ...detailed.map((scope) => ["scope", scope])], { "sec-fetch-site": site });
const connect = async (session) => {
  const location = new URL((await decide(session, "allow")).location);
  const token = await fetch(`${BASE}/oauth/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "authorization_code", code: location.searchParams.get("code"), client_id: mcpClient, redirect_uri: mcpRedirect, resource: `${BASE}/mcp`, code_verifier: verifier }),
  }).then((r) => r.json());
  const call = async (name, args = {}) => {
    const r = await fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${token.access_token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const text = await r.text();
    // La respuesta llega como JSON o como un único evento.
    const data = /^data: (.*)$/m.exec(text)?.[1] ?? text;
    const answer = r.ok ? JSON.parse(data) : {};
    return { status: r.status, text, result: answer.result ?? null, error: answer.error ?? null };
  };
  return { call, scope: token.scope, run: (name, args) => call("actions_run", { name, args }) };
};
res = await maria(authorizeUrl);
check("abrir el enlace pide permiso y no entrega acceso", res.status === 200 && res.text.includes("ChatGPT") && !res.text.includes("Cifras comerciales"), [res.status, res.text]);
res = await decide(maria, "allow", "cross-site");
check("otra página no puede aceptar por la persona", res.status === 403, res);
res = await decide(maria, "deny");
check("cancelar no entrega acceso", res.location?.includes("error=access_denied") && !res.location.includes("code="), res);
const ajenaCot = must("cotización ajena", await owner("/api/quotes", "POST", { contactId: ajeno, items: [{ name: "AJENO servicio", quantity: 1, unitPrice: 1000 }] }));
const ajenaCotId = ajenaCot.id ?? ajenaCot.quoteId ?? ajenaCot.quote?.id;
const casaPedro = must("catálogo", await owner("/api/catalog")).products.find((p) => p.name === "AJENO Casa de Pedro").id;
const iaMaria = await connect(maria);
const iaDuena = await connect(owner);
check("el permiso de la asesora no incluye cifras, correo ni configuración", !/metrics|email|settings/.test(iaMaria.scope), iaMaria.scope);
for (const [label, name, args] of [
  ["contactos", "list_contacts"], ["embudo", "get_pipeline"], ["cotizaciones", "list_quotes"], ["inventario", "list_catalog"],
]) {
  const mine = await iaMaria.call(name, args);
  check(`la IA de la asesora no lee ${label} de otros`, mine.result && !mine.result.isError && !mine.text.includes("AJENO") && !mine.text.includes(ajeno), mine.text);
  const all = await iaDuena.call(name, args);
  check(`la IA de la dueña sí lee ${label} de todos`, all.text.includes("AJENO") || all.text.includes(ajeno), all.text);
}
check("la IA de la asesora sí lee a su cliente", (await iaMaria.call("list_contacts")).text.includes("Cliente Mío"), null);
for (const [label, action] of [
  ["contacto ajeno", () => iaMaria.call("get_contact", { contactId: ajeno })],
  ["ficha de contacto ajena", () => iaMaria.run("contacts.get", { contactId: ajeno })],
  ["cotización ajena", () => iaMaria.run("quotes.get", { quoteId: ajenaCotId })],
  ["propiedad ajena", () => iaMaria.run("catalog.get", { productId: casaPedro })],
  ["cifras", () => iaMaria.call("get_commercial_metrics")],
  ["equipo", () => iaMaria.run("members.list", {})],
  ["cuentas de correo", () => iaMaria.run("email.accounts", {})],
]) {
  const out = await action();
  check(`la IA de la asesora no abre ${label}`, (out.result?.isError === true || /not found/.test(out.error?.message ?? "")) && !out.text.includes("Rogelio"), out.text);
}
check("la IA de la dueña abre la cotización", (await iaDuena.run("quotes.get", { quoteId: ajenaCotId })).text.includes("AJENO"), ajenaCot);

// ── Importar inventario, fichas y segmentos ──
const productos = async () => must("catálogo", await owner("/api/catalog")).products;
const importar = (session, csv) => session("/api/catalog/import", "POST", { csv });
res = await importar(maria, "nombre,precio_mxn,comision_porcentaje\nCasa nueva de María,1000000,9\nAJENO Casa de Pedro,1,99\n");
check("importar sobre una propiedad ajena se rechaza entero", res.status === 403 && res.json.error.message.includes("fila 3"), res.text);
let lista = await productos();
check("y no cambia ni crea nada", lista.find((p) => p.id === casaPedro).price === 250_000_000 && !lista.some((p) => p.name === "Casa nueva de María"), lista.map((p) => [p.name, p.price]));
res = await importar(maria, "nombre,precio_mxn,comision_porcentaje\nCasa nueva de María,1000000,9\n");
lista = await productos();
const nuevaMaria = lista.find((p) => p.name === "Casa nueva de María");
check("lo que importa la asesora queda a su nombre y sin comisión", res.json?.created === 1 && nuevaMaria?.assignedUserId === userId("maria") && nuevaMaria.commissionRateBps === 0, [res.text, nuevaMaria]);
res = await importar(maria, "nombre,precio_mxn\nCasa nueva de María,2000000\n");
check("y puede actualizar la suya", res.json?.updated === 1 && (await productos()).find((p) => p.id === nuevaMaria.id).price === 200_000_000, res.text);
res = await importar(owner, "nombre,precio_mxn,comision_porcentaje\nAJENO Casa de Pedro,2600000,5\n");
check("la dueña importa sobre cualquiera, con comisión", res.json?.updated === 1 && (await productos()).find((p) => p.id === casaPedro).commissionRateBps === 500, res.text);
check("la asesora no abre la ficha PDF de una propiedad ajena", (await maria(`/api/catalog/${casaPedro}/ficha`)).status === 404, null);
check("y sí la de la suya", (await maria(`/api/catalog/${nuevaMaria.id}/ficha`)).status === 200, null);
const guardar = (session, name, id) => session("/api/segments/saved", "PUT", { ...segmento, name, id });
const segDuena = must("segmento", await guardar(owner, "De la dueña")).segment.id;
check("la asesora no cambia el segmento de otra persona", (await guardar(maria, "Pirata", segDuena)).status === 403, null);
check("ni lo borra", (await maria(`/api/segments/saved?id=${segDuena}`, "DELETE")).status === 403, null);
const segMaria = must("segmento", await guardar(maria, "De María")).segment.id;
check("pero sí borra el suyo", (await maria(`/api/segments/saved?id=${segMaria}`, "DELETE")).status === 200, null);

// ── Cuentas de correo ──
const cuentaCorreo = { email: "ventas@e2e.test", imapHost: "imap.e2e.test", imapPort: 993, smtpHost: "smtp.e2e.test", smtpPort: 465, username: "ventas@e2e.test" };
const correoId = must("correo", await owner("/api/email/accounts", "POST", { ...cuentaCorreo, password: "secreta" })).accountId;
res = await owner(`/api/email/accounts/${correoId}`, "PATCH", { ...cuentaCorreo, imapHost: "imap.otro.test" });
check("cambiar de servidor pide otra vez la contraseña", res.status === 422 && res.json.error.code === "password_required", res.text);
check("cambiar solo la etiqueta no la pide", (await owner(`/api/email/accounts/${correoId}`, "PATCH", { ...cuentaCorreo, label: "Ventas" })).status === 200, null);

// ── Vencimiento según el día del negocio ──
const hoyUtc = new Date().toISOString().slice(0, 10);
const adelantada = new Date().getUTCHours() >= 11; // en Kiritimati (+14) ya es mañana; antes, en Pago Pago (-11) aún es ayer
must("zona", await owner("/api/settings/business", "PUT", { timezone: adelantada ? "Pacific/Kiritimati" : "Pacific/Pago_Pago" }));
const vence = adelantada ? hoyUtc : new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
await deuda({ concept: "Vence hoy", originalAmount: 1000, paymentAmount: 1000, frequency: "once", dueDate: vence });
check("una deuda vence con el día del negocio, no con el de UTC", (await debtOf("Vence hoy")).isOverdue === adelantada, await debtOf("Vence hoy"));

// ── Flujos interrumpidos ──
if (process.env.DATABASE_URL) {
  const { default: postgres } = await import("postgres");
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  const [{ organization_id: org }] = await sql`select organization_id from contact where id = ${ajeno}`;
  const conv = `cv_e2e_${run}`;
  await sql`insert into conversation (id, organization_id, contact_id, channel) values (${conv}, ${org}, ${ajeno}, 'whatsapp')
    on conflict do nothing`;
  const [{ id: conversationId }] = await sql`select id from conversation where contact_id = ${ajeno} and is_test = false`;
  const encolar = (id, rule) => sql`insert into automation_execution (id, organization_id, conversation_id, rule_id, triggered_by, status, scheduled_at)
    values (${id}, ${org}, ${conversationId}, ${rule}, 'stage_change', 'queued', now())`;
  await encolar(`ax_flujo_${run}`, `flow:${run}`);
  await encolar(`ax_regla_${run}`, `borrada-${run}`);
  let filas = [];
  for (let i = 0; i < 30; i += 1) {
    filas = await sql`select status, error, attempts from automation_execution where id in (${`ax_flujo_${run}`}, ${`ax_regla_${run}`})`;
    if (filas.every((fila) => fila.status !== "queued" && fila.status !== "running")) break;
    await wait(500);
  }
  check("un flujo interrumpido o sin regla se cancela y no intenta enviar", filas.length === 2 && filas.every((fila) => fila.status === "cancelled"), filas);
  const [{ n }] = await sql`select count(*)::int n from message where conversation_id = ${conversationId} and direction = 'out'`;
  check("y no deja ningún mensaje al cliente", n === 0, n);
  await sql.end();
} else console.log("SKIP flujos interrumpidos: falta DATABASE_URL");

// ── Mensajes en vivo ──
const abiertos = [];
for (let i = 0; i < 12; i += 1) abiertos.push(await owner.live());
const enVivo = await maria.live();
check("doce pestañas del equipo no dejan sin mensajes en vivo a la siguiente persona", abiertos.every((item) => item.status === 200) && enVivo.status === 200, enVivo.status);
const { settings: chat } = must("chat web", await owner("/api/settings/webchat"));
must("activar chat", await owner("/api/settings/webchat", "PUT", { enabled: true }));
const visitante = (visitorId, text) => fetch(`${BASE}/api/webchat/${chat.publicKey}/messages`, {
  method: "POST", headers: { origin: BASE, "content-type": "application/json" },
  body: JSON.stringify({ visitorId, text, name: `Visita ${visitorId.slice(0, 4)}` }),
});
const [vMia, vAjena] = [`mia0${run}`.padEnd(24, "a"), `otra${run}`.padEnd(24, "b")];
for (const visitor of [vMia, vAjena]) {
  const sent = await visitante(visitor, "Hola");
  if (sent.status >= 400) throw new Error(`webchat ${sent.status} ${await sent.text()}`);
}
await wait(1500);
const { contacts } = must("contactos", await owner("/api/contacts"));
for (const [prefix, who] of [["mia0", "maria"], ["otra", "pedro"]]) {
  must("asignar", await owner(`/api/contacts/${contacts.find((item) => item.name === `Visita ${prefix}`).id}`, "PATCH", { assignedUserId: userId(who) }));
}
await wait(15_500); // lo que se recuerda el permiso de una conversación
enVivo.text = "";
await visitante(vAjena, "SECRETO del cliente de Pedro");
await visitante(vMia, "Mensaje para María");
await wait(4000);
check("la asesora recibe en vivo el mensaje de su cliente", enVivo.text.includes("Mensaje para María"), enVivo.text);
check("la asesora no recibe en vivo el mensaje de un cliente ajeno", !enVivo.text.includes("SECRETO"), enVivo.text);
check("la dueña recibe los dos", ["SECRETO", "Mensaje para María"].every((text) => abiertos[0].text.includes(text)), abiertos[0].text.slice(-300));
for (const item of [...abiertos, enVivo]) item.close();

console.log(failures ? `\n${failures} fallos` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

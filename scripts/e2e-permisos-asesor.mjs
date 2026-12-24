/**
 * E2E de lo que un asesor NO debe ver ni tocar: deudas del negocio, tareas y
 * clientes ajenos, correo, cifras comerciales, automatizaciones y Laboratorio.
 * También cubre fechas y montos de las deudas.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true y AGENDA=on.
 */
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

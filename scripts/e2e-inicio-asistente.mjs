/**
 * E2E del asistente de Inicio: jamás actúa sobre un cliente que no entendió y
 * respeta los permisos del asesor.
 *
 * Levanta su propia IA simulada para decidir qué responde el modelo y revisar
 * qué datos recibió. La app debe correr en localhost, con ALLOW_SIGNUP=true y
 * OPENROUTER_BASE_URL=http://localhost:3999 (o el puerto de INICIO_AI_PORT).
 */
import { createServer } from "node:http";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-inicio-asistente solo puede ejecutarse contra localhost");
}

/** Lo que contestará la IA; `null` = la IA está caída. */
let aiReply = null;
let aiPrompt = "";
const ai = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    aiPrompt = body;
    res.setHeader("content-type", "application/json");
    if (aiReply === null) { res.statusCode = 400; res.end('{"error":{"message":"caída simulada"}}'); return; }
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify(aiReply) }, finish_reason: "stop" }] }));
  });
});
await new Promise((resolve) => ai.listen(Number(process.env.INICIO_AI_PORT ?? 3999), resolve));

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}

const PASSWORD = "password-e2e-123";
const run = Date.now().toString(36);
async function login(email, signUpName) {
  let cookie = "";
  const call = async (path, method = "GET", data) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { origin: BASE, "content-type": "application/json", cookie },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const set = res.headers.getSetCookie();
    if (set.length) cookie = set.map((item) => item.split(";")[0]).join("; ");
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const auth = signUpName
    ? await call("/api/auth/sign-up/email", "POST", { email, password: PASSWORD, name: signUpName })
    : await call("/api/auth/sign-in/email", "POST", { email, password: PASSWORD });
  call.cookie = () => cookie;
  if (auth.status !== 200) throw new Error(`No se pudo entrar como ${email}: ${JSON.stringify(auth.json)}`);
  return call;
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};

try {
  const owner = await login(`duena-${run}@e2e.test`, "Dueña");
  must("negocio", await owner("/api/auth/organization", "POST", { name: `Inicio ${run}` }));
  for (const name of ["maria", "pedro"]) {
    must(name, await owner("/api/settings/team", "POST", { name, email: `${name}-${run}@e2e.test`, password: PASSWORD, role: "member" }));
  }
  const members = must("miembros", await owner("/api/members")).members;
  const idOf = (name) => members.find((m) => m.email === `${name}-${run}@e2e.test`).userId;

  let phone = 6641230000;
  const contact = async (name, assignedUserId) => {
    const data = must(name, await owner("/api/contacts", "POST", { name, phone: String(phone += 1), assignedUserId }));
    return data.contact.id;
  };
  const ids = {
    propia: await contact("Laura Méndez", idOf("maria")),
    ana1: await contact("Ana Ruiz", idOf("maria")),
    ana2: await contact("Ana Torres", idOf("maria")),
    ajeno: await contact("Rogelio Secreto", idOf("pedro")),
  };
  must("gasto", await owner("/api/expenses", "POST", { descripcion: "Luz", categoria: "servicios", monto: 987654, metodo: "efectivo" }));
  const maria = await login(`maria-${run}@e2e.test`);

  /** Huella de lo que el asistente podría haber cambiado en cada cliente. */
  const snapshot = async () => {
    const out = {};
    for (const [key, id] of Object.entries(ids)) {
      const { contact: row } = must(key, await owner(`/api/contacts/${id}`));
      const { notes } = must(key, await owner(`/api/contacts/${id}/notes`));
      out[key] = `${row.customerStatus ?? ""}|${notes.length}`;
    }
    return JSON.stringify(out);
  };
  const order = async (call, message, reply, mode = "actuar") => {
    aiReply = reply;
    const res = await call("/api/inicio/command", "POST", { mode, message });
    return { status: res.status, text: res.json?.response ?? "" };
  };

  const before = await snapshot();
  const refused = async (name, call, message, reply, pattern) => {
    const res = await order(call, message, reply);
    check(name, res.status === 200 && pattern.test(res.text) && (await snapshot()) === before, res);
  };
  const lost = { action: "cambiar_estatus", estatus: "perdido" };
  await refused("sin nombre no cambia a nadie (dueña)", owner, "cambia el estatus a perdido", lost, /qué cliente/);
  await refused("sin nombre no cambia a nadie (asesora)", maria, "cambia el estatus a perdido", lost, /qué cliente/);
  await refused("con la IA caída tampoco adivina", maria, "cambia el estatus a perdido", null, /qué cliente/);
  await refused("un nombre inventado por la IA no vale", owner, "agrega nota no paga", { action: "agregar_nota", contacto: "Rogelio Secreto", nota: "no paga" }, /qué cliente/);
  await refused("un nombre repetido pide aclarar", maria, "marca a Ana como perdido", { ...lost, contacto: "Ana" }, /Ana Ruiz.*Ana Torres|Ana Torres.*Ana Ruiz/);
  await refused("la asesora no toca al cliente de otro", maria, "marca a Rogelio Secreto como perdido", { ...lost, contacto: "Rogelio Secreto" }, /No encontré/);
  await refused("ni con la IA caída", maria, "marca a Rogelio Secreto como perdido", null, /No encontré/);

  const own = await order(maria, "marca a laura mendez como pausado", { action: "cambiar_estatus", estatus: "pausado", contacto: "laura mendez" });
  const afterOwn = JSON.parse(await snapshot());
  check("la asesora sí cambia a su cliente, sin acentos", /Laura Méndez quedó como pausado/.test(own.text) && afterOwn.propia.startsWith("pausado"), { own, afterOwn });
  const note = await order(maria, "agrega nota a Ana Ruiz: pidió informes", null);
  const afterNote = JSON.parse(await snapshot());
  check("con la IA caída entiende la orden completa", /Nota agregada a Ana Ruiz/.test(note.text) && afterNote.ana1 !== afterOwn.ana1 && afterNote.ana2 === afterOwn.ana2, { note, afterNote });
  const byOwner = await order(owner, "marca a Rogelio Secreto como cerrado", { action: "cambiar_estatus", estatus: "cerrado", contacto: "Rogelio Secreto" });
  check("la dueña sí cambia a cualquier cliente", /Rogelio Secreto quedó como cerrado/.test(byOwner.text), byOwner);

  const created = await order(maria, "crea contacto Berenice Soto 6649998877", { tipo: "contacto", nombre: "Berenice Soto", telefono: "6649998877" }, "crear");
  const mine = must("clientes", await maria("/api/contacts")).contacts.map((c) => c.name);
  check("lo que crea la asesora queda a su cargo", /creado/.test(created.text) && mine.includes("Berenice Soto"), { created, mine });
  const task = await order(maria, "crea tarea Llamar al notario", { tipo: "tarea", nombre: "Llamar al notario", titulo: "Llamar al notario" }, "crear");
  const tasks = must("tareas", await maria("/api/tareas")).tasks;
  const saved = tasks.find((item) => item.title === "Llamar al notario");
  check("la tarea se crea sin colgarla de un proyecto ajeno", /creada/.test(task.text) && saved && !saved.projectId, { task, saved });

  const moneyMember = await order(maria, "analiza las ventas del mes", null, "analizar");
  check("la asesora no ve finanzas al analizar", /no tiene acceso/.test(moneyMember.text), moneyMember);
  const moneyOwner = await order(owner, "analiza las ventas del mes", null, "analizar");
  check("la dueña ve pesos, no centavos", moneyOwner.text.includes("9,876.54"), moneyOwner);

  for (const [path, body] of [
    ["/api/copilot/chat", { message: "dame el teléfono de Rogelio Secreto" }],
    ["/api/copilot/chat/stream", { message: "dame el teléfono de Rogelio Secreto" }],
    ["/api/inicio/command", { mode: "preguntar", message: "dame el teléfono de Rogelio" }],
  ]) {
    aiReply = { response: "ok" };
    aiPrompt = "";
    await maria(path, "POST", body);
    // La pregunta misma nombra a la persona: se busca solo la ficha del contexto.
    const leaked = /- Rogelio Secreto|Gastos: \$/.test(aiPrompt);
    check(`${path}: la IA no recibe datos ajenos`, aiPrompt.includes("Laura Méndez") && !leaked, { recibido: aiPrompt.length, leaked });
  }
  aiPrompt = "";
  await owner("/api/copilot/chat", "POST", { message: "¿qué clientes tengo?" });
  check("la dueña sigue consultando todo", /- Rogelio Secreto/.test(aiPrompt) && /Gastos: \$9,876.54/.test(aiPrompt), aiPrompt.length);

  // Un .md cargado por administración llega a la IA, también cuando pregunta un asesor.
  const upload = new FormData();
  upload.set("file", new File(["# Garantía\nLa garantía dura catorce meses."], "politicas.md", { type: "text/markdown" }));
  const loaded = await fetch(`${BASE}/api/copilot/knowledge`, { method: "POST", headers: { origin: BASE, cookie: owner.cookie() }, body: upload });
  aiPrompt = "";
  await maria("/api/copilot/chat", "POST", { message: "¿cuánto dura la garantía?" });
  check("la IA lee el .md de administración", loaded.status === 201 && aiPrompt.includes("catorce meses"), loaded.status);
} finally {
  ai.close();
}
console.log(failures ? `${failures} fallas` : "Asistente de Inicio: todo verde");
process.exit(failures ? 1 : 0);

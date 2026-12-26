/**
 * E2E del Copiloto con cifras exactas: el modelo elige la consulta, el servidor
 * calcula, y ni un asesor ni otro negocio reciben lo que no les toca.
 *
 * Levanta su propia IA simulada en COPILOTO_AI_PORT (4011); la app debe apuntar
 * OPENROUTER_BASE_URL a http://127.0.0.1:4011/llm y llevar FUNCIONES_NUEVAS=todas.
 */
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-copiloto solo puede ejecutarse contra localhost y una base local");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const sql = postgres(DB, { max: 1, onnotice: () => undefined });
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});

async function person(email, options = {}) {
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", ...options });
  context.setDefaultTimeout(20_000);
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const must = async (...args) => {
    const res = await call(...args);
    if (res.status >= 400) throw new Error(`${args[1] ?? "GET"} ${args[0]}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  return { context, call, must, email };
}

let plan = { consultas: [] };
let answered = "";
const ai = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    const system = JSON.parse(body).messages[0].content;
    const planning = system.startsWith("Eliges qué consultas");
    if (!planning) answered = system;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(planning ? plan : { response: "Listo" }) } }], usage: { prompt_tokens: 100, completion_tokens: 10 } }));
  });
});
await new Promise((resolve) => ai.listen(Number(process.env.COPILOTO_AI_PORT ?? 4011), "127.0.0.1", resolve));

try {
  const owner = await person(`dueno-cop-${run}@e2e.test`);
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name: "Dueña Copiloto" });
  await owner.call("/api/auth/organization", "POST", { name: `Copiloto ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${owner.email}`;
  await owner.must("/api/settings/ai", "PUT", { token: "clave-simulada-123" });
  const advisor = await person(`asesor-cop-${run}@e2e.test`);
  await owner.must("/api/settings/team", "POST", { name: "Aldo Asesor", email: advisor.email, password: PASSWORD, role: "member" });
  await advisor.must("/api/auth/sign-in/email", "POST", { email: advisor.email, password: PASSWORD });
  const [{ id: advisorId }] = await sql`select id from "user" where email = ${advisor.email}`;
  const { contact } = await owner.must("/api/contacts", "POST", { name: "Ángela Peña", phone: "6641230001", assignedUserId: advisorId });
  await owner.must("/api/contacts", "POST", { name: "Bruno Ajeno", phone: "6641230002" });
  // Quince pagos: más de los que caben en el listado de siempre.
  for (let i = 1; i <= 15; i += 1) await sql`insert into payment (id, organization_id, contact_id, monto, metodo, fecha) values (${`pay_${run}_${i}`}, ${org}, ${contact.id}, 10000, 'efectivo', ${`2026-03-${String(i).padStart(2, "0")}T18:00:00`}::timestamp)`;
  // 1 de abril a las 05:00 UTC sigue siendo 31 de marzo en México.
  await sql`insert into payment (id, organization_id, monto, metodo, fecha) values (${`pay_${run}_z`}, ${org}, 5000, 'efectivo', '2026-04-01T05:00:00'::timestamp)`;

  const ask = async (who, message, consultas) => { plan = { consultas }; answered = ""; await who.must("/api/copilot/chat", "POST", { message }); return answered; };
  const march = { de: "pagos", desde: "2026-03-01", hasta: "2026-03-31" };
  let text = await ask(owner, "¿Cuánto cobré en marzo?", [march]);
  check("suma todos los pagos del mes, en la hora del negocio", /Pagos recibidos \(desde 2026-03-01, hasta 2026-03-31[^)]*\): 16 · \$1,550\.00 MXN/.test(text), text.slice(text.indexOf("CIFRAS"), text.indexOf("CIFRAS") + 400));
  text = await ask(owner, "pagos de angela pena por mes", [{ de: "pagos", cliente: "angela pena", agrupar: "mes" }]);
  check("filtra por cliente sin acentos y agrupa", /2026-03: 15 · \$1,500\.00/.test(text), text.slice(text.indexOf("CIFRAS"), text.indexOf("CIFRAS") + 400));
  text = await ask(owner, "cuántos clientes", [{ de: "usuarios" }, { de: "clientes", detalle: true }]);
  check("una consulta inventada no corre; las demás sí", /Clientes y prospectos dados de alta \(todo[^)]*\): 2/.test(text), text.slice(0, 200));
  text = await ask(advisor, "¿Cuánto cobramos?", [march, { de: "clientes", detalle: true }]);
  check("un asesor no recibe el dinero", /no tiene permiso/.test(text) && !/1,550|1,500/.test(text));
  check("un asesor cuenta solo a sus clientes", /dados de alta[^:]*: 1\b/.test(text) && !text.includes("Bruno Ajeno"), text.slice(text.indexOf("CIFRAS"), text.indexOf("CIFRAS") + 400));
  const other = await person(`ajeno-cop-${run}@e2e.test`);
  await other.must("/api/auth/sign-up/email", "POST", { email: other.email, password: PASSWORD, name: "Ajena" });
  await other.call("/api/auth/organization", "POST", { name: `Ajeno ${run}` });
  await other.must("/api/settings/ai", "PUT", { token: "clave-simulada-456" });
  text = await ask(other, "¿Cuánto cobré en marzo?", [march]);
  check("otro negocio no ve estas cifras", /Pagos recibidos[^:]*: 0/.test(text), text.slice(0, 300));

  const usage = await owner.must("/api/settings/ai/usage");
  const mine = usage.rows.find((row) => row.source === "copiloto");
  check("cuenta el consumo sin guardar texto", mine?.calls >= 6 && mine.inputTokens >= 600 && mine.failures === 0, usage);
  check("un asesor no ve el consumo", (await advisor.call("/api/settings/ai/usage")).status === 403);
} catch (error) {
  failures += 1;
  console.log(`FAIL ${error.stack}`);
} finally {
  ai.close();
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

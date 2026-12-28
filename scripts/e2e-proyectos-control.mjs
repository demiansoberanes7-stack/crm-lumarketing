/**
 * E2E del control de proyectos: subtareas, dependencias, cronómetro, dinero,
 * entrega aceptada por el cliente sin cuenta y su encuesta.
 *
 * Necesita una base local, DATABASE_URL, ALLOW_SIGNUP=true y FUNCIONES_NUEVAS=todas.
 */
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-proyectos-control solo puede ejecutarse contra localhost y una base local");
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

try {
  const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
  const owner = await person(`dueno-pro-${run}@e2e.test`, iphone);
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name: "Dueña Proyecto" });
  await owner.call("/api/auth/organization", "POST", { name: `Proyectos ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${owner.email}`;
  const advisor = await person(`asesor-pro-${run}@e2e.test`);
  await owner.must("/api/settings/team", "POST", { name: "Aldo Asesor", email: advisor.email, password: PASSWORD, role: "member" });
  await advisor.must("/api/auth/sign-in/email", "POST", { email: advisor.email, password: PASSWORD });
  const [{ id: advisorId }] = await sql`select id from "user" where email = ${advisor.email}`;
  const { contact } = await owner.must("/api/contacts", "POST", { name: "Clara Cliente", phone: "6641230001" });
  const created = await owner.must("/api/projects", "POST", { name: "Sitio web", contactId: contact.id, assignedUserId: advisorId });
  const projectId = created.project?.id ?? created.projectId ?? created.id;
  const api = `/api/projects/${projectId}`;
  const task = async (title) => (await owner.must(`${api}/tasks`, "POST", { title })).taskId;
  const design = await task("Diseño");
  const build = await task("Programación");
  const control = (action, who = owner) => who.call(`${api}/control`, "POST", action);
  const read = (who = owner) => who.must(`${api}/control`);

  console.log("== Subtareas y dependencias ==");
  await control({ action: "subtask.add", taskId: design, title: "Boceto" });
  const [sub] = (await read()).subtasks;
  await control({ action: "subtask.set", id: sub.id, done: true });
  check("la subtarea queda hecha", (await read()).subtasks[0].done === true);
  check("se puede ordenar", (await control({ action: "dependency.add", taskId: build, dependsOnId: design })).status === 200);
  check("no se puede cerrar un círculo", (await control({ action: "dependency.add", taskId: design, dependsOnId: build })).status === 422);
  const finish = (id, who = owner, extra = {}) => who.call(`${api}/tasks/${id}`, "PATCH", { estado: "terminado", ...extra });
  check("una tarea que espera no se termina", (await finish(build)).status === 409);
  check("tampoco desde Tareas", (await owner.call(`/api/tareas/${build}`, "PATCH", { estado: "terminado" })).status === 409);
  check("un asesor no puede saltarlo", (await finish(build, advisor, { ignoreBlocked: true })).status === 403);
  check("administración sí", (await finish(build, owner, { ignoreBlocked: true })).status === 200);

  console.log("== Horas ==");
  check("inicia el cronómetro", (await control({ action: "timer.start", taskId: design })).status === 200);
  check("no hay dos a la vez", (await control({ action: "timer.start", taskId: null })).status === 409);
  await control({ action: "timer.stop" });
  await control({ action: "time.add", taskId: null, minutes: 120, date: new Date().toISOString() }, advisor);
  const seen = await read(advisor);
  check("el asesor ve solo sus horas y ningún dinero", seen.entries.length === 1 && seen.finance === null, seen);
  check("el asesor no cambia el dinero", (await control({ action: "expense.add", description: "x", kind: "Materiales", amountCents: 100 }, advisor)).status === 403);

  console.log("== Dinero ==");
  await sql`insert into quote (id, organization_id, quote_number, contact_id, status, total) values (${`qt_${run}`}, ${org}, ${`Q-${run}`}, ${contact.id}, 'accepted', 1000000)`;
  await owner.must(`${api}/quotes`, "POST", { quoteId: `qt_${run}` });
  await sql`insert into charge (id, organization_id, quote_id, contact_id, concept, total_amount, paid_amount) values (${`chg_${run}`}, ${org}, ${`qt_${run}`}, ${contact.id}, 'Anticipo', 1000000, 400000)`;
  await control({ action: "budget.set", amountCents: 300_000, minutes: 600, hourlyCostCents: 10_000 });
  await control({ action: "expense.add", description: "Hospedaje web", kind: "Servicios externos", amountCents: 50_000 });
  const money = (await read()).finance;
  check("acordado y cobrado van aparte", money.agreedCents === 1_000_000 && money.collectedCents === 400_000, money);
  check("la utilidad resta gastos y horas", money.expenseCents === 50_000 && money.laborCents >= 20_000 && money.profitCents === 1_000_000 - 50_000 - money.laborCents, money);
  check("el gasto es el mismo de Balance", (await owner.must("/api/expenses")).expenses.some((item) => item.descripcion === "Hospedaje web"));

  console.log("== Entre negocios ==");
  const other = await person(`ajeno-pro-${run}@e2e.test`);
  await other.must("/api/auth/sign-up/email", "POST", { email: other.email, password: PASSWORD, name: "Ajena" });
  await other.call("/api/auth/organization", "POST", { name: `Ajeno ${run}` });
  check("otro negocio no lee ni escribe", (await other.call(`${api}/control`)).status === 404 && (await control({ action: "timer.start", taskId: null }, other)).status === 404);

  console.log("== En el teléfono ==");
  const page = await owner.context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = (target, name) => (SHOTS ? target.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
  await page.goto(`/projects?projectId=${projectId}`);
  const deliveries = page.locator("[data-project-deliveries]");
  const steps = page.locator("[data-step-dialog]");
  const register = async (kind) => {
    await page.locator("[data-project-register]").getByRole("button", { name: "Registrar", exact: true }).tap();
    await page.locator(`[data-register-option=${kind}]`).tap();
  };
  const next = () => steps.getByRole("button", { name: "Siguiente" }).tap();
  await register("horas");
  await steps.getByLabel("Horas", { exact: true }).fill("1.5");
  await next();
  await steps.getByRole("button", { name: "Guardar horas" }).tap();
  await steps.waitFor({ state: "detached" });
  check("las horas se guardan por pasos", (await read()).entries.some((item) => item.minutes === 90));
  await register("gasto");
  await next();
  check("sin el dato indispensable no avanza y dice qué falta", (await steps.getByRole("alert").innerText()).includes("Escribe en qué se gastó"));
  await steps.getByLabel("En qué se gastó", { exact: true }).fill("Dominio");
  await next();
  await steps.getByLabel("Monto (MXN)").fill("250.50");
  await steps.getByRole("button", { name: "Guardar gasto" }).tap();
  await steps.waitFor({ state: "detached" });
  check("el gasto se guarda por pasos", (await read()).finance.expenses.some((item) => item.description === "Dominio" && item.amountCents === 25_050));
  await register("entrega");
  await steps.getByLabel("Qué se entrega").fill("Primera versión");
  await next();
  await steps.getByRole("button", { name: "Guardar entrega" }).tap();
  await deliveries.getByText("Esperando al cliente").waitFor();
  await page.locator("[data-project-money]").scrollIntoViewIfNeeded();
  await shot(page, "proyecto-dinero");
  await deliveries.scrollIntoViewIfNeeded();
  await shot(page, "proyecto-entregas");
  check("cabe en el teléfono", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  console.log("== El cliente ==");
  const [delivery] = (await read()).deliveries;
  const path = new URL(delivery.url).pathname;
  const client = await browser.newContext({ baseURL: BASE, ...iphone });
  const visit = await client.newPage();
  await visit.goto(path);
  await shot(visit, "entrega-cliente");
  const text = await visit.locator("main").innerText();
  check("no ve costos ni nombres del equipo", !/Hospedaje|Aldo|\$|Programación/.test(text), text);
  await visit.getByLabel("Tu nombre").fill("Clara");
  await visit.getByRole("button", { name: "Aceptar la entrega" }).tap();
  await visit.getByText("¿Cómo te fue con nosotros?").waitFor();
  for (const group of await visit.locator("fieldset").all()) await group.locator("label").nth(3).tap();
  await shot(visit, "entrega-encuesta");
  await visit.getByRole("button", { name: "Enviar opinión" }).tap();
  await visit.getByText("¡Gracias por tu opinión!").waitFor();
  const after = await read();
  check("queda aceptada por el cliente", after.deliveries[0].status === "aceptada" && after.deliveries[0].byClient && after.deliveries[0].responderName === "Clara", after.deliveries);
  check("queda la encuesta", after.survey?.overall === 4, after.survey);
  const post = (target, body) => fetch(`${BASE}/api/public/deliveries/${target}`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify(body) }).then((res) => res.status);
  const token = path.split("/").at(-1);
  check("no se contesta dos veces", (await post(token, { status: "correcciones", name: "Otra", comment: "x" })) === 409);
  check("un enlace alterado no sirve", (await post(`${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`, { status: "aceptada", name: "Otra" })) === 404);
  check("sin errores en la página", errors.length === 0, errors);
} catch (error) {
  failures += 1;
  console.log(`FAIL ${error.stack}`);
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

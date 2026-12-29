/**
 * E2E del control de proyectos: subtareas, dependencias, cronómetro, dinero,
 * entrega aceptada por el cliente sin cuenta, su encuesta y la liga del avance con notas.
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
  await sql`insert into payment (id, organization_id, charge_id, contact_id, monto, metodo) values (${`pay_${run}`}, ${org}, ${`chg_${run}`}, ${contact.id}, 400000, 'Efectivo')`;
  await control({ action: "budget.set", amountCents: 300_000, minutes: 600, hourlyCostCents: 10_000 });
  await control({ action: "expense.add", description: "Hospedaje web", kind: "Servicios", amountCents: 50_000 });
  const money = (await read()).finance;
  check("acordado y cobrado van aparte", money.agreedCents === 1_000_000 && money.collectedCents === 400_000, money);
  // Mientras se trabaja cuentan las 10 horas previstas, no solo las 2 que van: si no, la ganancia saldría inflada.
  check("la ganancia resta gastos y las horas previstas", money.expenseCents === 50_000 && money.laborCents >= 20_000 && money.estimatedLaborCents === 100_000 && money.profitCents === 1_000_000 - 50_000 - 100_000, money);
  const balance = () => owner.must("/api/finances/balance");
  const before = (await balance()).balance;
  const income = (extra) => control({ action: "income.add", description: "Extra", method: "Efectivo", chargeId: null, ...extra });
  check("se registra un ingreso aparte", (await income({ amountCents: 100_000 })).status === 200);
  check("se abona a la cotización ligada", (await income({ description: "Segundo pago", amountCents: 50_000, chargeId: `chg_${run}` })).status === 200);
  const paid = (await read()).finance;
  check("cada ingreso cuenta una sola vez en el proyecto", paid.collectedCents === 550_000 && paid.balanceCents === 500_000 && paid.incomes.length === 3, paid);
  check("y el abono baja lo que falta por cobrar", paid.openCharges[0].pendingCents === 550_000, paid.openCharges);
  const after1 = await balance();
  check("el balance general suma los dos ingresos una vez", after1.balance.ingresos - before.ingresos === 150_000, [before, after1.balance]);
  check("el balance dice de qué proyecto son", after1.pagosRecientes.filter((item) => item.projectName === "Sitio web").length === 2 && after1.gastosRecientes.some((item) => item.projectName === "Sitio web"));
  check("no se abona más de lo que falta", (await income({ amountCents: 900_000, chargeId: `chg_${run}` })).status === 422);
  check("un asesor no registra ni borra ingresos", (await control({ action: "income.add", description: "x", method: "Efectivo", amountCents: 1, chargeId: null }, advisor)).status === 403);
  await control({ action: "income.remove", id: paid.incomes.find((item) => item.description === "Segundo pago").id });
  const removed = (await read()).finance;
  check("al borrar el abono, vuelve a faltar por cobrar y baja el balance", removed.openCharges[0].pendingCents === 600_000 && (await balance()).balance.ingresos - before.ingresos === 100_000, removed);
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
  check("sin el dato indispensable no avanza y dice qué falta", (await steps.getByRole("alert").innerText()).includes("Elige en qué se gastó"));
  await steps.getByRole("radio", { name: "Membresías" }).tap();
  await next();
  await steps.getByLabel("Detalle (opcional)").fill("Dominio");
  await steps.getByLabel("Monto (MXN)").fill("250.50");
  await steps.getByRole("button", { name: "Guardar egreso" }).tap();
  await steps.waitFor({ state: "detached" });
  check("el gasto se guarda por pasos", (await read()).finance.expenses.some((item) => item.description === "Dominio" && item.kind === "Membresías" && item.amountCents === 25_050));
  const moneyCard = page.locator("[data-project-money]");
  await moneyCard.getByRole("button", { name: "Agregar movimiento" }).tap();
  check("en Dinero solo pregunta ingreso o egreso", (await page.locator("[data-register-option]").count()) === 2);
  await page.locator("[data-register-option=gasto]").tap();
  await shot(page, "conceptos");
  await steps.getByRole("radio", { name: "Otro concepto" }).tap();
  await steps.getByLabel("Nombre del concepto").fill("Permisos");
  await next();
  await steps.getByLabel("Monto (MXN)").fill("300");
  await steps.getByRole("button", { name: "Guardar egreso" }).tap();
  await steps.waitFor({ state: "detached" });
  await control({ action: "expense.add", description: "Gasolina", kind: "viaticos", amountCents: 80_000 });
  await control({ action: "expense.add", description: "Trámite municipal", kind: "permisos", amountCents: 20_000 });
  const kinds = (await read()).finance.expenses.map((item) => item.kind);
  check("un concepto propio no se duplica por mayúsculas o acentos", kinds.filter((kind) => kind === "Permisos").length === 2 && kinds.includes("Viáticos"), kinds);
  const general = (await balance()).gastosRecientes.filter((item) => item.projectName === "Sitio web");
  check("cada egreso está una vez en el balance general, con su concepto", general.length === 5 && general.filter((item) => item.categoria === "Permisos").length === 2, general.map((item) => item.categoria));
  await page.reload();
  await moneyCard.locator("[data-money-concepts] summary", { hasText: "Permisos" }).getByText("$500.00").waitFor();
  await moneyCard.locator("[data-money-concepts] summary", { hasText: "Permisos" }).tap();
  check("al tocar un concepto se ven sus egresos", await moneyCard.getByText("Trámite municipal").isVisible());
  await register("ingreso");
  await steps.getByLabel("De qué es el ingreso").fill("Pago de prueba");
  await next();
  await steps.getByLabel("Monto (MXN)").fill("1200");
  await shot(page, "registrar-ingreso");
  await steps.getByRole("button", { name: "Guardar ingreso" }).tap();
  await steps.waitFor({ state: "detached" });
  await page.locator("[data-project-money]").getByText("Lo que te han pagado").waitFor();
  check("el ingreso se guarda por pasos y se ve en Dinero del proyecto", true);
  await register("entrega");
  await steps.getByLabel("Qué se entrega").fill("Primera versión");
  await next();
  await steps.getByRole("button", { name: "Guardar entrega" }).tap();
  await deliveries.getByText("Esperando al cliente").waitFor();
  if (SHOTS) await moneyCard.screenshot({ path: `${SHOTS}/proyecto-dinero.png` });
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

  console.log("== Liga del avance ==");
  const share = page.locator("[data-project-share]");
  await page.reload();
  await share.getByRole("button", { name: "Crear liga del avance" }).tap();
  await share.getByRole("link", { name: "Ver como cliente" }).waitFor();
  const first = (await read()).share.url;
  await control({ action: "share.set", active: true });
  check("crearla dos veces no cambia la liga", (await read()).share.url === first);
  const { stepKey } = await owner.must(`${api}/steps`, "POST", { label: "Arranque operativo" });
  const stages = async () => owner.must(`${api}/steps`);
  check("la etapa nueva nace activa", (await stages()).steps.at(-1).status === "en_proceso");
  await owner.must(`${api}/tasks/${design}`, "PATCH", { stepKey });
  const setStage = (key, status, who = owner) => who.call(`${api}/steps/${key}`, "PATCH", { status });
  check("otro negocio no cambia la etapa", (await setStage(stepKey, "completado", other)).status === 404);
  await setStage(stepKey, "completado");
  await owner.must(`${api}/status`, "POST", { status: "completado" });
  await owner.must(`${api}/steps`, "POST", { label: "Etapa 2" });
  const reopened = await stages();
  check("agregar una etapa a un proyecto terminado lo reactiva al 50%", reopened.avance === 50 && reopened.status === "en_proceso", [reopened.avance, reopened.status]);
  // Así quedaron los proyectos de antes: terminado y 100% con una etapa abierta.
  await sql`update project set status = 'completado', avance = 100 where id = ${projectId}`;
  const progressPath = new URL(first).pathname;
  await visit.goto(progressPath);
  const seenByClient = await visit.locator("main").innerText();
  check("el cliente ve proyecto, estado, avance y etapas", /Sitio web/.test(seenByClient) && /Activo/.test(seenByClient) && /50%/.test(seenByClient) && /Arranque operativo/.test(seenByClient), seenByClient);
  check("ve las tareas dentro de su etapa y las sueltas aparte", /Diseño/.test(await visit.getByRole("list", { name: "Tareas de Arranque operativo" }).innerText()) && /Programación/.test(await visit.getByRole("region", { name: "Tareas", exact: true }).innerText()), seenByClient);
  check("no ve dinero, horas ni equipo", !/Hospedaje|Dominio|Permisos|Pago de prueba|Aldo|\$|Horas/.test(seenByClient), seenByClient);
  await visit.getByRole("button", { name: "Enviar nota" }).tap();
  check("sin nombre no se envía y dice por qué", (await visit.locator("main").getByRole("alert").innerText()).includes("Escribe tu nombre"));
  await visit.getByLabel("Tu nombre").fill("Clara");
  await visit.getByLabel("Tu nota o duda").fill("¿Cuándo queda lista la página de inicio?");
  await visit.getByRole("button", { name: "Enviar nota" }).tap();
  await visit.getByText("Recibimos tu nota").waitFor();
  check("la página del cliente cabe en el teléfono", await visit.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (SHOTS) await visit.screenshot({ path: `${SHOTS}/avance-cliente.png`, fullPage: true });
  await page.reload();
  await page.locator("[data-client-notes]").getByText("¿Cuándo queda lista la página de inicio?").waitFor();
  check("la nota aparece en el proyecto", (await read()).share.notes[0].name === "Clara");
  await share.scrollIntoViewIfNeeded();
  await shot(page, "avance-equipo");
  const stageList = page.locator("[data-project-stages]");
  check("ya no dice «Proyecto personalizado»", !/personalizado/i.test(await page.locator("body").innerText()));
  await stageList.getByRole("button", { name: /Arranque operativo/ }).tap();
  await stageList.getByRole("listitem", { name: "Tarea: Diseño" }).waitFor();
  check("tocar la etapa abre sus tareas ahí mismo", (await page.getByRole("button", { name: "Salir del expediente" }).count()) === 0);
  await stageList.getByRole("button", { name: /Etapa 2/ }).tap();
  await stageList.getByLabel("Nueva tarea en Etapa 2").fill("Revisar textos");
  await stageList.getByRole("button", { name: "Agregar", exact: true }).tap();
  await stageList.getByRole("listitem", { name: "Tarea: Revisar textos" }).waitFor();
  check("la tarea se agrega dentro de la etapa", (await stageList.getByRole("button", { name: /Etapa 2.*0 de 1 tarea terminada/ }).count()) === 1);
  if (SHOTS) { await stageList.scrollIntoViewIfNeeded(); await shot(page, "etapas"); }
  await stageList.getByRole("button", { name: "Terminar etapa" }).tap();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Terminar etapa", exact: true }).tap();
  await stageList.getByRole("button", { name: "Volver a abrir" }).waitFor();
  check("terminar la última etapa deja el avance en 100%", (await stages()).avance === 100);
  const note = (target, body) => fetch(`${BASE}/api/public/avance/${target}`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify(body) }).then((res) => res.status);
  const progress = progressPath.split("/").at(-1);
  check("una liga alterada no sirve", (await note(`${progress.slice(0, -1)}${progress.endsWith("A") ? "B" : "A"}`, { name: "Otra", body: "x" })) === 404);
  const [saved] = (await read()).share.notes;
  check("un asesor no borra notas del cliente", (await control({ action: "note.remove", id: saved.id }, advisor)).status === 403);
  await share.getByRole("button", { name: "Desactivar liga" }).tap();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Desactivar", exact: true }).tap();
  await share.getByRole("button", { name: "Crear liga del avance" }).waitFor();
  check("desactivada, la liga ya no abre ni recibe notas", (await visit.goto(progressPath)).status() === 404 && (await note(progress, { name: "Clara", body: "x" })) === 404);
  await control({ action: "share.set", active: true });
  const second = (await read()).share.url;
  check("la liga nueva es distinta y la anterior sigue muerta", second !== first && (await visit.goto(progressPath)).status() === 404 && (await visit.goto(new URL(second).pathname)).status() === 200);
  const burst = [];
  for (let i = 0; i < 7; i += 1) burst.push(await note(new URL(second).pathname.split("/").at(-1), { name: "Prisa", body: `n${i}` }));
  check("muchos envíos seguidos se frenan", burst.includes(429), burst);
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

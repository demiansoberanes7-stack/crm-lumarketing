/**
 * E2E de la salud del cliente: la cifra sale de lo registrado, un dato que falta
 * se dice, el asesor solo ve lo suyo y caer en riesgo avisa una vez.
 * La app debe correr con FUNCIONES_NUEVAS=todas. Solo contra localhost.
 */
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-salud solo puede ejecutarse contra localhost y una base local");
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
  const owner = await person(`dueno-sal-${run}@e2e.test`, devices["iPhone 13"]);
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name: "Dueña Salud" });
  await owner.call("/api/auth/organization", "POST", { name: `Salud ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${owner.email}`;
  const advisor = await person(`asesor-sal-${run}@e2e.test`);
  await owner.must("/api/settings/team", "POST", { name: "Aldo Asesor", email: advisor.email, password: PASSWORD, role: "member" });
  await advisor.must("/api/auth/sign-in/email", "POST", { email: advisor.email, password: PASSWORD });
  const [{ id: advisorId }] = await sql`select id from "user" where email = ${advisor.email}`;

  const client = async (name, phone, mine) => {
    const { contact } = await owner.must("/api/contacts", "POST", { name, phone, ...(mine ? { assignedUserId: advisorId } : {}) });
    await sql`update contact set customer_since = now(), is_draft = false, assigned_user_id = ${mine ? advisorId : null} where id = ${contact.id}`;
    return contact.id;
  };
  const good = await client("Ángela Peña", "6641230001", true);
  const bad = await client("Íñigo Muñoz", "6641230002", false);
  const empty = await client("Zoé Sin Historia", "6641230003", true);

  let serial = 0;
  const pay = (contactId, days) => sql`insert into payment (id, organization_id, contact_id, metodo, monto, fecha) values (${`pay_${run}${serial++}`}, ${org}, ${contactId}, 'Transferencia', 100000, now() at time zone 'UTC' - make_interval(days => ${days}))`;
  const talk = async (contactId, days, isTest = false, wait = 5) => {
    const id = `cnv_${run}${serial++}`;
    await sql`insert into conversation (id, organization_id, contact_id, channel, is_test) values (${id}, ${org}, ${contactId}, 'whatsapp', ${isTest})`;
    for (const day of days) await sql`insert into message (id, organization_id, conversation_id, direction, text, status, created_at) values (${`msg_${run}${serial++}`}, ${org}, ${id}, 'in', 'Hola', 'delivered', now() at time zone 'UTC' - make_interval(days => ${day})), (${`msg_${run}${serial++}`}, ${org}, ${id}, 'out', 'Con gusto', 'delivered', now() at time zone 'UTC' - make_interval(days => ${day}) + make_interval(mins => ${wait}))`;
  };
  await pay(good, 10);
  await talk(good, Array.from({ length: 12 }, (_, i) => i * 5 + 1));
  await pay(bad, 400);
  await talk(bad, [80], false, 4000);
  await sql`update contact set created_at = now() - interval '200 days' where id = ${bad}`;
  await sql`update lead_stage_event set occurred_at = now() - interval '200 days' where contact_id = ${bad}`;
  await talk(empty, [1, 2, 3], true, 9000);

  const all = await owner.must("/api/health-score");
  const of = (list, id) => list.clients.find((item) => item.id === id);
  check("a quien se le contesta y se atiende seguido sale en 100", of(all, good)?.score === 100 && of(all, good)?.band === "saludable", of(all, good));
  check("a quien se dejó esperando y sin contacto sale en riesgo y con consejo", of(all, bad)?.band === "riesgo" && of(all, bad)?.factors.respuesta === 15 && Boolean(of(all, bad)?.advice), of(all, bad));
  check("sin citas ni tareas se dice, no se inventa", of(all, good)?.factors.seguimientos === null, of(all, good));
  check("una conversación de prueba no cuenta y aun así tiene calificación", of(all, empty)?.factors.respuesta === null && of(all, empty)?.score === 100, of(all, empty));
  const lone = await client("Úrsula Esperando", "6641230004", false);
  const waiting = `cnv_${run}w`;
  await sql`insert into conversation (id, organization_id, contact_id, channel) values (${waiting}, ${org}, ${lone}, 'whatsapp')`;
  await sql`insert into message (id, organization_id, conversation_id, direction, text, status, created_at) values (${`msg_${run}w`}, ${org}, ${waiting}, 'in', '¿Siguen ahí?', 'delivered', now() at time zone 'UTC' - interval '10 hours')`;
  check("un mensaje sin contestar ya va contando la espera", of(await owner.must("/api/health-score"), lone)?.factors.respuesta === 50);
  await sql`insert into project_task (id, organization_id, contact_id, title, estado, due_date) values (${`tsk_${run}`}, ${org}, ${lone}, 'Llamar', 'pendiente', now() at time zone 'UTC' - interval '5 days')`;
  check("una tarea vencida baja los seguimientos", of(await owner.must("/api/health-score"), lone)?.factors.seguimientos === 0);
  // La tarea vencida abriría la ventana de seguimiento encima de la pantalla.
  await sql`delete from project_task where contact_id = ${lone}`;
  await sql`delete from contact where id = ${lone}`;
  check("el más urgente va primero", all.clients[0].id === bad, all.clients.map((c) => c.name));

  const own = await advisor.must("/api/health-score");
  check("el asesor solo recibe a los suyos", own.clients.length === 2 && !of(own, bad), own.clients.map((c) => c.name));
  check("el asesor no abre la de otro", (await advisor.call(`/api/health-score/${bad}`)).status === 404);
  check("el asesor no cambia los pesos", (await advisor.call("/api/health-score", "PUT", all.config)).status === 403);
  check("pesos que no suman 100 se rechazan", (await owner.call("/api/health-score", "PUT", { ...all.config, weights: { ...all.config.weights, respuesta: 90 } })).status === 422);

  const other = await person(`otro-sal-${run}@e2e.test`);
  await other.must("/api/auth/sign-up/email", "POST", { email: other.email, password: PASSWORD, name: "Otro negocio" });
  await other.call("/api/auth/organization", "POST", { name: `Otro salud ${run}` });
  const foreign = await other.call(`/api/health-score/${good}`);
  check("otro negocio no llega a este cliente", foreign.status === 404 || foreign.status === 403, foreign);

  await sql`insert into contact_health (contact_id, organization_id, day, score) values (${bad}, ${org}, date '2026-11-01', 90) on conflict do nothing`;
  check("no compara con la calificación de antes, que medía otra cosa", (await owner.must(`/api/health-score/${bad}`)).history.every((item) => item.day >= "2026-12-30"));

  const page = await owner.context.newPage();
  await page.goto("/contacts/salud");
  await page.getByRole("region", { name: "En riesgo" }).waitFor();
  const row = page.locator('[data-health-client="Íñigo Muñoz"]');
  check("la lista dice qué hacer", /Contéstale|Llámale|contacto/.test(await row.innerText()), await row.innerText());
  await row.locator("summary").click();
  await row.getByText("Sin datos").first().waitFor();
  check("al tocarlo explica cada parte", (await row.innerText()).includes("Tiempo de respuesta"));
  check("no se sale de la pantalla", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/salud-lista.png` });
  await page.getByRole("button", { name: /Cómo se califica|Opciones/ }).first().click();
  const form = page.locator("[data-health-config]");
  if (!(await form.isVisible())) await page.getByRole("button", { name: "Cómo se califica" }).click();
  await form.getByLabel("Tiempo de respuesta").fill("20");
  check("avisa si no suma 100", await form.getByRole("button", { name: "Guardar calificación" }).isDisabled());
  await form.getByLabel("Constancia").fill("25");
  await form.getByRole("button", { name: "Guardar calificación" }).click();
  await form.waitFor({ state: "hidden" });
  check("guarda los pesos nuevos", (await owner.must("/api/health-score")).config.weights.respuesta === 20);
  await page.goto(`/contacts?contact=${good}`);
  await page.locator("[data-contact-health]").waitFor();
  await page.locator("[data-contact-health]").scrollIntoViewIfNeeded();
  check("la ficha muestra la salud", (await page.locator("[data-contact-health]").innerText()).includes("Saludable"));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/salud-ficha.png` });

  // ── Cierre: se marca y se quita en la ficha, y es lo que cuenta el Dashboard ──
  const closings = async () => ({
    captacion: (await owner.must("/api/dashboard/captacion?period=30d")).totals.won,
    comparativo: (await owner.must("/api/dashboard?period=30d")).byAdvisor.reduce((sum, row) => sum + row.won, 0),
    reporte: (await owner.must("/api/reports?periodo=actual")).report.figures.find((figure) => figure.key === "won").value,
  });
  const none = await closings();
  check("ser cliente no cuenta como cierre", none.captacion === 0 && none.comparativo === 0 && none.reporte === 0, none);
  const box = page.locator("[data-contact-closing]");
  await box.scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cierre-antes.png` });
  await box.getByRole("button", { name: "Registrar cierre" }).click();
  const capture = page.getByRole("dialog", { name: "Registrar cierre" });
  await capture.getByLabel("Fecha del cierre").waitFor();
  await capture.getByRole("button", { name: "Siguiente" }).click();
  await capture.getByLabel("Monto de la operación").fill("1500000");
  await capture.getByLabel("Lo que vas a cobrar").fill("45000");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cierre-captura.png` });
  await capture.getByRole("button", { name: "Guardar cierre" }).click();
  await box.locator("[data-closing-id]").waitFor();
  const card = await box.innerText();
  check("queda con su monto, su asesor y lo que se va a cobrar", /1,500,000\.00/.test(card) && card.includes("Aldo Asesor") && /45,000\.00/.test(card), card);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cierre-marcado.png` });
  const one = await closings();
  check("cuenta uno en captación, comparativo y reporte", one.captacion === 1 && one.comparativo === 1 && one.reporte === 1, one);
  check("un asesor no marca el de otro", (await advisor.call(`/api/contacts/${bad}`, "PATCH", { closed: true })).status === 404);
  await page.reload();
  await box.getByRole("button", { name: /Quitar el cierre/ }).click();
  await page.getByRole("button", { name: "Quitar cierre", exact: true }).click();
  await box.locator("[data-closing-id]").waitFor({ state: "detached" });
  const undone = await closings();
  check("al quitarlo deja de contar", undone.captacion === 0 && undone.comparativo === 0 && undone.reporte === 0, undone);
} catch (error) {
  check("la prueba terminó", false, String(error?.stack ?? error));
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

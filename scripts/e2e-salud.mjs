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
    await sql`update contact set contact_type = 'cliente', is_draft = false, assigned_user_id = ${mine ? advisorId : null} where id = ${contact.id}`;
    return contact.id;
  };
  const good = await client("Ángela Peña", "6641230001", true);
  const bad = await client("Íñigo Muñoz", "6641230002", false);
  const empty = await client("Zoé Sin Historia", "6641230003", true);

  let serial = 0;
  const pay = (contactId, days) => sql`insert into payment (id, organization_id, contact_id, metodo, monto, fecha) values (${`pay_${run}${serial++}`}, ${org}, ${contactId}, 'Transferencia', 100000, now() at time zone 'UTC' - make_interval(days => ${days}))`;
  const talk = async (contactId, days, isTest = false) => {
    const id = `cnv_${run}${serial++}`;
    await sql`insert into conversation (id, organization_id, contact_id, channel, is_test) values (${id}, ${org}, ${contactId}, 'whatsapp', ${isTest})`;
    for (const day of days) await sql`insert into message (id, organization_id, conversation_id, direction, text, status, created_at) values (${`msg_${run}${serial++}`}, ${org}, ${id}, 'in', 'Hola', 'delivered', now() at time zone 'UTC' - make_interval(days => ${day}))`;
  };
  await pay(good, 10);
  await talk(good, Array.from({ length: 12 }, (_, i) => i * 5 + 1));
  await pay(bad, 400);
  await talk(bad, [170]);
  await talk(empty, [1, 2, 3], true);

  const all = await owner.must("/api/health-score");
  const of = (list, id) => list.clients.find((item) => item.id === id);
  check("quien habla y compra seguido sale en 100", of(all, good)?.score === 100 && of(all, good)?.band === "saludable", of(all, good));
  check("quien se alejó sale en riesgo y con consejo", of(all, bad)?.band === "riesgo" && Boolean(of(all, bad)?.advice), of(all, bad));
  check("lo que no se sabe se dice, no se inventa", of(all, good)?.factors.satisfaccion === null && of(all, good)?.factors.seguimientos === null, of(all, good));
  check("una conversación de prueba no cuenta", of(all, empty)?.score === null, of(all, empty));
  check("el más urgente va primero", all.clients[0].id === bad, all.clients.map((c) => c.name));

  const own = await advisor.must("/api/health-score");
  check("el asesor solo recibe a los suyos", own.clients.length === 2 && !of(own, bad), own.clients.map((c) => c.name));
  check("el asesor no abre la de otro", (await advisor.call(`/api/health-score/${bad}`)).status === 404);
  check("el asesor no cambia los pesos", (await advisor.call("/api/health-score", "PUT", all.config)).status === 403);
  check("pesos que no suman 100 se rechazan", (await owner.call("/api/health-score", "PUT", { ...all.config, weights: { ...all.config.weights, compras: 90 } })).status === 422);

  const other = await person(`otro-sal-${run}@e2e.test`);
  await other.must("/api/auth/sign-up/email", "POST", { email: other.email, password: PASSWORD, name: "Otro negocio" });
  await other.call("/api/auth/organization", "POST", { name: `Otro salud ${run}` });
  const foreign = await other.call(`/api/health-score/${good}`);
  check("otro negocio no llega a este cliente", foreign.status === 404 || foreign.status === 403, foreign);

  await sql`insert into contact_health (contact_id, organization_id, day, score) values (${bad}, ${org}, current_date - 40, 90), (${bad}, ${org}, current_date - 1, 70)`;
  const detail = await owner.must(`/api/health-score/${bad}`);
  check("guarda y entrega el historial", detail.history.length >= 2, detail.history);

  const page = await owner.context.newPage();
  await page.goto("/contacts/salud");
  await page.getByRole("region", { name: "En riesgo" }).waitFor();
  const row = page.locator('[data-health-client="Íñigo Muñoz"]');
  check("la lista dice cuánto bajó", (await row.innerText()).includes("bajó"), await row.innerText());
  await row.locator("summary").click();
  await row.getByText("Sin datos").first().waitFor();
  await row.locator("figure").waitFor();
  check("al tocarlo explica cada parte", (await row.innerText()).includes("Compras y contrataciones"));
  check("no se sale de la pantalla", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/salud-lista.png` });
  await page.getByRole("button", { name: /Cómo se califica|Opciones/ }).first().click();
  const form = page.locator("[data-health-config]");
  if (!(await form.isVisible())) await page.getByRole("button", { name: "Cómo se califica" }).click();
  await form.getByLabel("Compras y contrataciones").fill("20");
  check("avisa si no suma 100", await form.getByRole("button", { name: "Guardar calificación" }).isDisabled());
  await form.getByLabel("Satisfacción").fill("25");
  await form.getByRole("button", { name: "Guardar calificación" }).click();
  await form.waitFor({ state: "hidden" });
  check("guarda los pesos nuevos", (await owner.must("/api/health-score")).config.weights.compras === 20);
  await page.goto(`/contacts?contact=${good}`);
  await page.locator("[data-contact-health]").waitFor();
  await page.locator("[data-contact-health]").scrollIntoViewIfNeeded();
  check("la ficha muestra la salud", (await page.locator("[data-contact-health]").innerText()).includes("Saludable"));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/salud-ficha.png` });
} catch (error) {
  check("la prueba terminó", false, String(error?.stack ?? error));
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

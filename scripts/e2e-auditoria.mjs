/**
 * E2E del registro de actividad y del control de sesiones: quién hizo qué, con
 * valor anterior y nuevo; sesiones que de verdad se cierran; nada entre negocios.
 *
 * Necesita una base local, DATABASE_URL, ALLOW_SIGNUP=true y AUDIT_LOG=on.
 */
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-auditoria solo puede ejecutarse contra localhost y una base local");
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

const IPHONE_UA = devices["iPhone 13"].userAgent;
const until = async (read, done) => { for (let i = 0; i < 40; i += 1) { const value = await read(); if (done(value)) return value; await new Promise((r) => setTimeout(r, 150)); } return read(); };

try {
  const owner = await person(`dueno-aud-${run}@e2e.test`);
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name: "Dueña Uno" });
  await owner.call("/api/auth/organization", "POST", { name: `Auditoría ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${owner.email}`;
  const add = async (key, name, role) => {
    const member = await person(`${key}-aud-${run}@e2e.test`);
    await owner.must("/api/settings/team", "POST", { name, email: member.email, password: PASSWORD, role });
    await member.must("/api/auth/sign-in/email", "POST", { email: member.email, password: PASSWORD });
    return member;
  };
  const admin = await add("admin", "Ada Admin", "admin");
  const advisor = await add("asesor", "Aldo Asesor", "member");
  const events = async (params = "", who = owner) => (await who.must(`/api/settings/activity${params}`)).events;
  const find = (test, params) => until(async () => (await events(params)).find(test), Boolean);

  console.log("== Qué se registra ==");
  const { contact } = await admin.must("/api/contacts", "POST", { name: "Clara Cliente", phone: "6641230001" });
  check("crear", Boolean(await find((e) => e.action === "crear" && e.module === "Contactos" && e.recordLabel === "Clara Cliente" && e.actor === "Ada Admin")), await events());
  const { supplier } = await owner.must("/api/suppliers", "POST", { name: "Maderas" });
  await owner.must(`/api/suppliers/${supplier.id}`, "PATCH", { name: "Maderas del Valle", phone: "6641119999" });
  const change = await find((e) => e.action === "cambiar" && e.module === "Proveedores");
  check("cambiar guarda antes y después", change?.changes.some((c) => c.field === "Nombre" && c.from === "Maderas" && c.to === "Maderas del Valle"), change);
  check("los teléfonos quedan recortados", change?.changes.some((c) => c.field === "Teléfono" && c.to === "••••9999"), change);
  check("dice con qué equipo", Boolean(change?.device), change);
  await owner.must(`/api/contacts/${contact.id}`, "PATCH", { assignedUserId: (await sql`select id from "user" where email = ${advisor.email}`)[0].id }).catch(() => null);
  check("el alta de equipo dice quién y con qué rol", Boolean(await find((e) => e.module === "Equipo" && e.changes.some((c) => c.field === "Aldo Asesor" && c.to === "member"))));
  await owner.must("/api/settings/business", "PUT", { name: "Negocio" }).catch(() => owner.call("/api/settings/business", "PATCH", { name: "Negocio" }));
  // El renglón se escribe después de contestar: se cuenta cuando ya no llega ninguno.
  let total = -1;
  for (let quiet = 0; quiet < 4; await new Promise((r) => setTimeout(r, 250))) {
    const now = (await events()).length;
    quiet = now === total ? quiet + 1 : 0;
    total = now;
  }
  await owner.must("/api/contacts");
  await owner.call(`/api/suppliers/${supplier.id}`, "PATCH", { name: "" });
  await new Promise((r) => setTimeout(r, 500));
  check("leer o fallar no deja renglón", (await events()).length === total);
  await owner.must(`/api/suppliers/${supplier.id}`, "DELETE");
  check("eliminar o archivar conserva el nombre", Boolean(await find((e) => ["eliminar", "archivar"].includes(e.action) && e.recordLabel === "Maderas del Valle")));

  console.log("== Filtros ==");
  check("por módulo", (await events("?module=Contactos")).every((e) => e.module === "Contactos"));
  check("por texto", (await events("?q=Clara")).length > 0 && (await events("?q=%25")).length === 0);
  check("por fecha futura, nada", (await events(`?from=${new Date(Date.now() + 86_400_000).toISOString()}`)).length === 0);

  console.log("== Protección ==");
  check("un asesor no la ve", (await advisor.call("/api/settings/activity")).status === 403 && (await advisor.call("/api/settings/sessions")).status === 403);
  check("la API no permite borrarla", (await owner.call("/api/settings/activity", "DELETE")).status === 405);
  check("la base rechaza modificarla", await sql`update audit_event set actor_name = 'Otra' where organization_id = ${org}`.then(() => false, () => true));
  const other = await person(`ajeno-aud-${run}@e2e.test`);
  await other.must("/api/auth/sign-up/email", "POST", { email: other.email, password: PASSWORD, name: "Ajena" });
  await other.call("/api/auth/organization", "POST", { name: `Ajeno ${run}` });
  check("otro negocio no ve nada de este", !(await events("", other)).some((e) => ["Dueña Uno", "Ada Admin", "Aldo Asesor"].includes(e.actor)));

  console.log("== Sesiones ==");
  const sessions = async (who = owner) => (await who.must("/api/settings/sessions")).sessions;
  const phone = await person(advisor.email, { userAgent: IPHONE_UA });
  await phone.must("/api/auth/sign-in/email", "POST", { email: advisor.email, password: PASSWORD });
  const onPhone = await until(async () => (await sessions()).find((s) => s.system === "iPhone"), (s) => s?.unusual);
  check("avisa de un equipo nuevo", onPhone?.unusual === true && onPhone.name === "Aldo Asesor", onPhone);
  check("no entrega el token", !JSON.stringify(await sessions()).includes("token"));
  const mine = (await sessions(admin)).find((s) => s.role === "owner");
  check("un administrador no cierra la del propietario", mine.canClose === false && (await admin.call("/api/settings/sessions", "DELETE", { sessionId: mine.id })).status === 404);
  check("otro negocio tampoco", (await other.call("/api/settings/sessions", "DELETE", { sessionId: onPhone.id })).status === 404);
  check("la del teléfono funciona", (await phone.call("/api/contacts")).status === 200);

  const page = await owner.context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = (name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings/sessions");
  await page.getByRole("button", { name: /Cerrar iPhone/ }).waitFor();
  await shot("sesiones");
  await page.getByRole("button", { name: /Cerrar iPhone/ }).click();
  await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
  await page.getByText("Sesión cerrada.").waitFor();
  check("cerrada, ese equipo ya no entra", (await phone.call("/api/contacts")).status === 401);
  check("las demás siguen", (await advisor.call("/api/contacts")).status === 200 && (await owner.call("/api/contacts")).status === 200);
  await owner.must("/api/settings/sessions", "DELETE", { userId: onPhone.userId });
  check("cerrar todas las de una persona", (await advisor.call("/api/contacts")).status === 401);
  check("el cierre queda registrado", Boolean(await find((e) => e.action === "cerrar_sesion" && e.recordLabel === "Aldo Asesor")));

  await page.goto("/settings/activity");
  const row = page.locator('[data-activity-row="cambiar"]').filter({ hasText: "Maderas del Valle" }).first();
  await row.locator("summary").click();
  check("la pantalla muestra el detalle", await row.getByText("Maderas", { exact: true }).waitFor().then(() => true, () => false));
  check("cabe en el teléfono", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await shot("actividad");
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

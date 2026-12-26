/**
 * E2E de archivar en el buzón: uno, varios y todos, con deshacer, sin borrar nada
 * y sin tocar el correo de otro negocio. Solo contra localhost.
 */
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-buzon solo puede ejecutarse contra localhost y una base local");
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
  const owner = await person(`dueno-buz-${run}@e2e.test`, devices["iPhone 13"]);
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name: "Dueña Buzón" });
  await owner.call("/api/auth/organization", "POST", { name: `Buzon ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${owner.email}`;
  const other = await person(`otro-buz-${run}@e2e.test`);
  await other.must("/api/auth/sign-up/email", "POST", { email: other.email, password: PASSWORD, name: "Otro negocio" });
  await other.call("/api/auth/organization", "POST", { name: `Otro buzon ${run}` });

  const account = `em_${run}`;
  await sql`insert into email_account (id, organization_id, label, email_address, smtp_host, smtp_port, smtp_user, smtp_pass_cipher, smtp_pass_iv, smtp_pass_tag, imap_host, imap_port, imap_user, imap_pass_cipher, imap_pass_iv, imap_pass_tag)
    values (${account}, ${org}, 'Avisos', 'avisos@e2e.test', 'smtp.e2e.test', 465, 'avisos@e2e.test', 'x', 'x', 'x', 'imap.e2e.test', 993, 'avisos@e2e.test', 'x', 'x', 'x')`;
  let serial = 0;
  const mail = async (from, subject, threadId = null) => {
    const n = serial++;
    await sql`insert into email_message (id, organization_id, account_id, message_id, thread_id, from_email, "to", subject, body_text, direction, created_at)
      values (${`eml_${run}${n}`}, ${org}, ${account}, ${`<m${n}.${run}@e2e.test>`}, ${threadId}, ${from}, ${sql.json({ value: [] })}, ${subject}, 'Hola', 'inbound', now() at time zone 'UTC' - make_interval(hours => ${50 - n}))`;
    return `<m${n}.${run}@e2e.test>`;
  };
  const first = await mail("angela@e2e.test", "Visita a la casa");
  await mail("inigo@e2e.test", "Cotización");
  await mail("rebote@e2e.test", "Correo devuelto");
  const threads = async (archived) => (await owner.must(`/api/email/threads?accountId=${account}${archived ? "&archived=1" : ""}`)).threads;
  const unread = async () => (await owner.must("/api/email/stats")).unread;

  const page = await owner.context.newPage();
  await page.goto("/inbox?channel=email");
  await page.getByRole("button", { name: "Archivar correos" }).click();
  await page.getByRole("checkbox", { name: /Correo devuelto/ }).click();
  check("al elegir no se abre el correo", await page.getByRole("checkbox", { name: /Correo devuelto/ }).getAttribute("aria-checked") === "true");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/buzon-elegir.png` });
  await page.getByRole("button", { name: "Archivar", exact: true }).click();
  await page.getByText("1 correo archivado.").waitFor();
  check("archiva solo el elegido", (await threads()).length === 2 && (await threads(true)).length === 1);
  await page.waitForFunction(() => /(^|\D)2(\D|$)/.test([...document.querySelectorAll('a[href="/inbox"]')].map((a) => a.textContent).join(" ")), null, { timeout: 8_000 }).then(() => check("el número del menú baja al instante", true), () => check("el número del menú baja al instante", false));
  check("lo archivado no cuenta como pendiente", (await unread()) === 2, await unread());

  await page.getByRole("button", { name: "Archivar correos" }).click();
  await page.getByRole("checkbox", { name: "Todos" }).click();
  await page.getByRole("button", { name: "Archivar todos" }).click();
  await page.getByText("2 correos archivados.").waitFor();
  check("archiva todos", (await threads()).length === 0 && (await threads(true)).length === 3);
  await page.getByRole("button", { name: "Deshacer" }).click();
  await page.getByText("2 correos de vuelta en el buzón.").waitFor();
  check("deshacer devuelve solo los de ese momento", (await threads()).length === 2 && (await threads(true)).length === 1);
  check("no se borró ninguno", Number((await sql`select count(*) from email_message where account_id = ${account}`)[0].count) === 3);

  await owner.must("/api/email/archive", "POST", { accountId: account, archived: true, all: true });
  await mail("angela@e2e.test", "Re: Visita a la casa", first);
  const back = await threads();
  check("si contestan, la conversación vuelve completa", back.length === 1 && back[0].messages.length === 2, back);
  check("y no se repite en archivados", (await threads(true)).length === 2);

  const ids = back[0].messages.map((m) => m.id);
  const foreign = await other.call("/api/email/archive", "POST", { accountId: account, archived: true, ids });
  check("otro negocio no puede archivarlos", foreign.status === 404 && (await threads()).length === 1, foreign);
  check("sin decir qué correos, se rechaza", (await owner.call("/api/email/archive", "POST", { accountId: account, archived: true })).status === 422);
  // Cambiar de vista mientras la sincronía sigue en camino.
  await page.route("**/api/email/accounts/*/sync", async (route) => { await new Promise((r) => setTimeout(r, 1_500)); await route.continue(); });
  await page.reload();
  const options = page.getByRole("button", { name: /^Opciones/ });
  if (await options.isVisible()) await options.click();
  await page.getByRole("button", { name: "Archivados" }).click();
  await page.getByRole("button", { name: "Devolver o eliminar" }).click();
  await page.waitForTimeout(2_500);
  check("una sincronía atrasada no revuelve las vistas", (await page.getByRole("checkbox", { name: /Visita a la casa/ }).count()) === 0);
  await page.getByRole("checkbox", { name: /Cotización/ }).click();
  await page.getByRole("button", { name: "Devolver al buzón" }).click();
  await page.getByText("1 correo de vuelta en el buzón.").waitFor();
  check("se puede devolver desde archivados", (await threads()).length === 2);
  const [{ n: before }] = await sql`select count(*)::int as n from email_message where account_id = ${account}`;
  check("no se elimina lo que sigue en el buzón", (await owner.call("/api/email/archive", "DELETE", { accountId: account, ids })).status === 404);
  check("otro negocio no elimina", (await other.call("/api/email/archive", "DELETE", { accountId: account, all: true })).status === 404);
  await page.getByRole("button", { name: "Devolver o eliminar" }).click();
  await page.getByRole("checkbox", { name: "Todos" }).click();
  await page.getByRole("button", { name: "Eliminar", exact: true }).click();
  await page.getByRole("button", { name: "Eliminar para siempre" }).click();
  await page.getByText("eliminado para siempre.").waitFor();
  const [{ n: after }] = await sql`select count(*)::int as n from email_message where account_id = ${account}`;
  const marks = await sql`select * from email_deleted where account_id = ${account}`;
  check("se elimina de verdad y deja solo una huella", after === before - 1 && marks.length === 1 && !JSON.stringify(marks).includes("e2e.test"), { before, after, marks });
  check("no se sale de la pantalla", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
} catch (error) {
  if (SHOTS) for (const context of browser.contexts()) for (const p of context.pages()) await p.screenshot({ path: `${SHOTS}/buzon-falla.png` }).catch(() => undefined);
  check("la prueba terminó", false, String(error?.stack ?? error));
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

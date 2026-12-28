/**
 * E2E del reporte: cifras contra lo sembrado, origen con inversión, Excel y
 * envío por un servidor de correo simulado en MAIL_MOCK_PORT (4025). La app debe
 * llevar FUNCIONES_NUEVAS=todas, MAIL_TRUSTED_HOSTS=localhost y
 * NODE_EXTRA_CA_CERTS con el certificado de MAIL_MOCK_CERT (su llave, en MAIL_MOCK_KEY). Solo contra localhost.
 */
import { mkdirSync } from "node:fs";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:tls";
import { createCipheriv, randomBytes } from "node:crypto";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-reportes solo puede ejecutarse contra localhost y una base local");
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

const inbox = [];
/** Lo justo de SMTP para recibir. */
const smtp = createServer({ cert: readFileSync(process.env.MAIL_MOCK_CERT), key: readFileSync(process.env.MAIL_MOCK_KEY) }, (socket) => {
  let data = null; let buffer = ""; let to = [];
  const say = (line) => socket.write(`${line}\r\n`);
  say("220 e2e");
  socket.on("error", () => undefined);
  socket.on("data", (chunk) => {
    buffer += chunk;
    for (;;) {
      if (data !== null) {
        const end = buffer.indexOf("\r\n.\r\n");
        if (end < 0) return;
        inbox.push({ to, raw: buffer.slice(0, end) });
        buffer = buffer.slice(end + 5); data = null; to = []; say("250 ok"); continue;
      }
      const at = buffer.indexOf("\r\n");
      if (at < 0) return;
      const line = buffer.slice(0, at); buffer = buffer.slice(at + 2);
      if (/^EHLO/i.test(line)) { say("250-e2e"); say("250 AUTH PLAIN"); }
      else if (/^AUTH/i.test(line)) say("235 ok");
      else if (/^RCPT/i.test(line)) { to.push(line.match(/<(.*)>/)[1]); say("250 ok"); }
      else if (/^DATA/i.test(line)) { data = ""; say("354 go"); }
      else if (/^QUIT/i.test(line)) { say("221 bye"); socket.end(); }
      else say("250 ok");
    }
  });
});

try {
  const owner = await person(`dueno-rep-${run}@e2e.test`, devices["iPhone 13"]);
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name: "Dueña Reporte" });
  await owner.call("/api/auth/organization", "POST", { name: `Reporte ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${owner.email}`;
  const advisor = await person(`asesor-rep-${run}@e2e.test`);
  await owner.must("/api/settings/team", "POST", { name: "Aldo Asesor", email: advisor.email, password: PASSWORD, role: "member" });
  await advisor.must("/api/auth/sign-in/email", "POST", { email: advisor.email, password: PASSWORD });
  const [{ id: advisorId }] = await sql`select id from "user" where email = ${advisor.email}`;

  const { report: { range, previous } } = await owner.must("/api/reports?periodo=mes");
  const noon = (day) => `${day} 20:00:00`;
  let serial = 0;
  const pay = (contactId, day, cents) => sql`insert into payment (id, organization_id, contact_id, metodo, monto, fecha) values (${`pay_${run}${serial++}`}, ${org}, ${contactId}, 'Transferencia', ${cents}, ${noon(day)}::timestamp)`;
  const client = async (name, phone, campaign) => {
    const { contact } = await owner.must("/api/contacts", "POST", { name, phone, assignedUserId: advisorId });
    if (campaign) await sql`insert into attribution_event (id, organization_id, contact_id, touch_type, attribution_type, campaign_name) values (${`att_${run}${serial++}`}, ${org}, ${contact.id}, 'first', 'ad', ${campaign}) on conflict do nothing`;
    await sql`update attribution_event set campaign_name = ${campaign ?? null}, source = null, utm_campaign = null where contact_id = ${contact.id} and touch_type = 'first'`;
    await sql`update lead_stage_event set occurred_at = ${noon(range.from)}::timestamp where contact_id = ${contact.id}`;
    return contact.id;
  };
  const a = await client("Ángela Peña", "6641230001", "Casas de verano");
  await client("Íñigo Muñoz", "6641230002", "Casas de verano");
  const c = await client("Zoé Directa", "6641230003", null);
  await pay(a, range.from, 300_000_00); await pay(c, range.to, 50_000_00); await pay(a, previous.to, 100_000_00);
  // A las 11 de la noche del último día: sigue siendo de ese mes para el negocio.
  await sql`insert into expense (id, organization_id, fecha, descripcion, categoria, monto, metodo) values (${`exp_${run}`}, ${org}, ${noon(range.to)}::timestamp, 'Anuncios', 'Marketing', 2000000, 'Tarjeta')`;
  await sql`insert into campaign_insight (id, organization_id, platform, campaign_external_id, campaign_name, date_start, date_stop, currency, spend_cents) values (${`ins_${run}`}, ${org}, 'meta_ads', ${run}, 'casas de verano', ${range.from}::date, ${range.from}::date, 'MXN', 1000000)`;

  const { report } = await owner.must("/api/reports?periodo=mes");
  const figure = (key) => report.figures.find((item) => item.key === key);
  check("cobrado del mes y del anterior", figure("income").value === 350_000_00 && figure("income").before === 100_000_00, figure("income"));
  check("queda = cobrado menos gastos", figure("net").value === 330_000_00, figure("net"));
  check("prospectos nuevos", figure("prospects").value === 3, figure("prospects"));
  const summer = report.origins.find((item) => item.name.toLowerCase() === "casas de verano");
  check("costo por prospecto y ganancia de la campaña", summer?.prospects === 2 && summer.costPerProspectCents === 5_000_00 && summer.returnPercent === 2900, summer);
  check("sin inversión no se inventa costo", report.origins.filter((item) => item !== summer).every((item) => item.costPerProspectCents === null && item.returnPercent === null), report.origins);
  check("por asesor", report.advisors.find((item) => item.name === "Aldo Asesor")?.incomeCents === 350_000_00, report.advisors);
  check("un asesor no lo ve", (await advisor.call("/api/reports")).status === 403 && (await advisor.call("/api/reports/pdf")).status === 403);
  const pdf = await owner.context.request.get(`${BASE}/api/reports/pdf?periodo=mes`);
  const file = await pdf.body();
  check("se descarga en PDF", pdf.status() === 200 && file.subarray(0, 5).toString() === "%PDF-" && /attachment/.test(pdf.headers()["content-disposition"]), [pdf.status(), pdf.headers()["content-disposition"]]);
  if (SHOTS) writeFileSync(`${SHOTS}/reporte.pdf`, file);
  const other = await person(`otro-rep-${run}@e2e.test`);
  await other.must("/api/auth/sign-up/email", "POST", { email: other.email, password: PASSWORD, name: "Otro negocio" });
  await other.call("/api/auth/organization", "POST", { name: `Otro reporte ${run}` });
  const foreign = await other.call("/api/reports?periodo=mes");
  check("otro negocio no ve estas cifras", foreign.status >= 400 || foreign.json.report.figures.every((item) => item.value === 0), foreign);

  await new Promise((resolve) => smtp.listen(Number(process.env.MAIL_MOCK_PORT ?? 4025), "127.0.0.1", resolve));
  const seal = (plain) => { const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", Buffer.from(process.env.ENCRYPTION_KEY, "base64"), iv); const body = Buffer.concat([cipher.update(plain), cipher.final()]); return [body.toString("base64"), iv.toString("base64"), cipher.getAuthTag().toString("base64")]; };
  const [cc, iv, tag] = seal("x");
  await sql`insert into email_account (id, organization_id, label, email_address, smtp_host, smtp_port, smtp_secure, smtp_user, smtp_pass_cipher, smtp_pass_iv, smtp_pass_tag, imap_host, imap_port, imap_user, imap_pass_cipher, imap_pass_iv, imap_pass_tag)
    values (${`em_${run}`}, ${org}, 'Avisos', 'avisos@e2e.test', 'localhost', ${Number(process.env.MAIL_MOCK_PORT ?? 4025)}, true, 'avisos', ${cc}, ${iv}, ${tag}, 'localhost', 993, 'avisos', ${cc}, ${iv}, ${tag})`;

  const page = await owner.context.newPage();
  await page.goto("/dashboard/reporte?periodo=mes");
  await page.locator('[data-figure="income"]').waitFor();
  check("la pantalla dice cuánto y cuánto cambió", (await page.locator('[data-figure="income"]').innerText()).includes("+250%"), await page.locator('[data-figure="income"]').innerText());
  check("no se sale de la pantalla", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/reporte.png`, fullPage: false });
  // ── Qué lleva el reporte: partes, métricas, gráficas y orden ──
  check("trae la gráfica de dinero", await page.locator('[data-block="finanzas"] [data-chart="days"]').isVisible());
  await page.getByRole("button", { name: /Qué lleva el reporte/ }).tap();
  const parts = page.locator("[data-report-parts]");
  await parts.locator('[data-part="insumos"]').getByLabel("Elaboración", { exact: true }).check();
  await parts.locator('[data-part="finanzas"]').getByLabel("Gastos", { exact: true }).uncheck();
  await parts.locator('[data-part="ventas"]').getByLabel("Gráfica").uncheck();
  await parts.getByRole("button", { name: "Bajar Dinero" }).tap();
  if (SHOTS) await parts.screenshot({ path: `${SHOTS}/reporte-partes.png` });
  await parts.getByRole("button", { name: "Guardar reporte" }).tap();
  await parts.getByText("Guardado. Así saldrá").waitFor();
  const order = await page.locator("[data-block]").evaluateAll((nodes) => nodes.map((node) => node.dataset.block));
  check("respeta el orden y lo elegido", order.indexOf("ventas") < order.indexOf("finanzas") && order.includes("insumos") && (await page.locator('[data-figure="spent"]').count()) === 0 && (await page.locator('[data-block="ventas"] [data-chart]').count()) === 0, order);
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar PDF" }).tap();
  check("el botón de arriba baja el PDF", (await downloading).suggestedFilename().endsWith(".pdf"));
  check("y ya no hay Opciones", (await page.getByRole("button", { name: /^Opciones/ }).count()) === 0);
  if (SHOTS) { writeFileSync(`${SHOTS}/reporte.pdf`, await (await owner.context.request.get(`${BASE}/api/reports/pdf?periodo=mes`)).body()); await page.locator('[data-block="finanzas"]').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/reporte-graficas.png` }); }
  const form = page.locator("[data-report-schedule]");
  await form.getByLabel("Enviarlo solo").check();
  await form.getByRole("button", { name: "Guardar" }).click();
  await form.getByRole("alert").waitFor();
  check("pide cuenta y destinatario", true);
  await form.locator("select").nth(2).selectOption({ index: 1 });
  await form.getByLabel("Quién lo recibe").fill("uno@e2e.test");
  await form.getByRole("button", { name: "Agregar" }).click();
  await form.getByLabel("Quién lo recibe").fill("dos@e2e.test");
  await form.getByRole("button", { name: "Guardar" }).click();
  await form.getByText("Guardado.").waitFor();
  await page.getByRole("button", { name: "Enviar este ahora" }).click();
  await form.getByText("Guardado.").waitFor({ state: "hidden" });
  await form.locator("[role=status], [role=alert]").waitFor();
  check("dice a cuántos salió", (await page.locator("[data-report-schedule]").innerText()).includes("Enviado a 2 correos."), await page.locator("[data-report-schedule]").innerText());
  check("sale un correo por persona, con las cifras", inbox.length === 2 && inbox.every((mail) => mail.to.length === 1) && inbox[0].raw.replace(/=\r?\n/g, "").includes("350,000.00") && !inbox[0].raw.includes("<td>Gastos"), inbox.map((mail) => [mail.to, mail.raw.slice(0, 200)]));
  if (SHOTS) writeFileSync(`${SHOTS}/reporte.eml`, inbox[0].raw);
} catch (error) {
  check("la prueba terminó", false, String(error?.stack ?? error));
} finally {
  await browser.close();
  await sql.end();
  smtp.close();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

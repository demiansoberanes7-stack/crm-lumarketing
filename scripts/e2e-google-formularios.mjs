/**
 * Formularios de Google Ads: el dueño crea la clave, Google entrega (con la forma de su
 * guía oficial), se descartan repetidos y claves malas, y el prospecto queda con sus
 * respuestas y su asesor. No habla con Google. Contra `next build` + `next start`.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const local = (url) => ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
if (!local(BASE) || !local(process.env.DATABASE_URL)) throw new Error("e2e-google-formularios solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const digits = String(Date.now()).slice(-6);
const phone = (n) => `664${n}${digits}`;
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const errors = [];
async function session(viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  context.setDefaultTimeout(20_000);
  await context.route("**/api/events*", (route) => route.abort());
  context.on("page", (page) => page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.message}`)));
  const api = async (path, method = "GET", data, multipart) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}), ...(multipart ? { multipart } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  return { context, api };
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};
const emailOf = (name) => `${name.toLowerCase()}-${run}@e2e.test`;
async function business(name) {
  const who = await session();
  must("alta", await who.api("/api/auth/sign-up/email", "POST", { email: emailOf(name), password: PASSWORD, name }));
  must("negocio", await who.api("/api/auth/organization", "POST", { name: `${name} ${run}` }));
  return who;
}
async function advisor(owner, name) {
  must(name, await owner.api("/api/settings/team", "POST", { name, email: emailOf(name), password: PASSWORD, role: "member" }));
  const who = await session();
  must(`entrar ${name}`, await who.api("/api/auth/sign-in/email", "POST", { email: emailOf(name), password: PASSWORD }));
  return who;
}
const shot = async (page, name, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };

const owner = await business("Marea");
const other = await business("Monte");
const ana = await advisor(owner, "Ana");
const { members } = must("miembros", await owner.api("/api/members"));
const ANA = members.find((member) => member.email === emailOf("Ana")).userId;
const { config } = must("reparto", await owner.api("/api/settings/reparto"));
config.enabled = true;
config.advisors[ANA] = { ...config.advisors[ANA], participates: true };
must("encender reparto", await owner.api("/api/settings/reparto", "PUT", { config, before: {} }));

// ── El dueño lo conecta desde su teléfono ──
const page = await owner.context.newPage();
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/settings/marketing`);
const card = page.getByRole("region", { name: "Formularios de Google Ads" });
await card.getByRole("button", { name: "Conectar formularios de Google" }).click();
const url = await card.getByLabel("URL del webhook", { exact: true }).inputValue();
const key = await card.getByLabel("Clave", { exact: true }).inputValue();
check("la clave cabe en el campo de Google", key.length >= 24 && key.length <= 50, key.length);
check("la tarjeta cabe en el teléfono", await card.evaluate((node) => [...node.querySelectorAll("*")].every((item) => item.getBoundingClientRect().right <= innerWidth + 1)));
if (SHOTS) await card.screenshot({ path: `${SHOTS}/google-formularios.png` });
const saved = (await owner.api("/api/settings/google-leads")).json;
check("la clave no se vuelve a mostrar", !JSON.stringify(saved).includes(key) && saved.last4 === key.slice(-4), saved);
check("un asesor no ve ni cambia la conexión", (await ana.api("/api/settings/google-leads")).status === 403 && (await ana.api("/api/settings/google-leads", "POST")).status === 403);

const path = new URL(url).pathname;
const google = await session();
const lead = (id, n, extra = {}) => ({
  lead_id: `${run}-${id}`, api_version: "1.0", form_id: 55, campaign_id: 987654, google_key: key, lead_submit_time: new Date().toISOString(),
  user_column_data: [{ column_id: "FULL_NAME", string_value: "Gina Google" }, { column_id: "PHONE_NUMBER", string_value: `+52${phone(n)}` }, { column_id: "PRICE_RANGE", string_value: "2 millones" }, { column_id: "PREFERRED_LOCATION", string_value: "Playas" }],
  ...extra,
});
const send = (data, to = path) => google.api(to, "POST", data);
const contacts = async (n) => sql`select id, assigned_user_id as advisor, ficha, organization_id as org from contact where phone = ${`52${phone(n)}`}`;

check("con mala clave no entra nadie", (await send(lead("a", 1, { google_key: "mala" }))).status === 403 && (await contacts(1)).length === 0);
const otherOrg = (await other.api("/api/settings/google-leads")).json.path;
check("la clave de un negocio no sirve en otro", (await send(lead("a", 1), otherOrg)).status === 403);
check("un envío incompleto no se reintenta", (await send({ google_key: key })).status === 400);
check("la prueba de Google confirma sin crear a nadie", (await send(lead("t", 1, { is_test: true }))).status === 200 && (await contacts(1)).length === 0 && Boolean((await owner.api("/api/settings/google-leads")).json.testedAt));

const answers = await Promise.all([send(lead("b", 1)), send(lead("b", 1))]);
check("dos entregas a la vez: 200 o reintento", answers.every((res) => [200, 503].includes(res.status)) && answers.some((res) => res.status === 200), answers);
const again = await send(lead("b", 1));
check("repetido responde 200 con {}", again.status === 200 && JSON.stringify(again.json) === "{}", again);
const [gina, ...copies] = await contacts(1);
const notes = await sql`select body from contact_note where contact_id = ${gina.id}`;
check("un solo prospecto y una sola nota", copies.length === 0 && notes.length === 1, notes);
check("con sus respuestas y su asesor", gina.advisor === ANA && gina.ficha.zona_interes === "Playas" && gina.ficha["campaña"] === "Google Ads 987654", gina);
await send(lead("c", 1, { user_column_data: [{ column_id: "FULL_NAME", string_value: "Otro nombre" }, { column_id: "PHONE_NUMBER", string_value: phone(1) }] }));
check("otro formulario del mismo teléfono suma una nota", (await contacts(1)).length === 1 && (await sql`select 1 from contact_note where contact_id = ${gina.id}`).length === 2);
const report = (await owner.api("/api/dashboard/captacion?period=30d")).json;
check("sale en la captación como Google Ads", report.byChannel.some((row) => row.name === "Google Ads" && row.prospects === 1), report.byChannel);

await card.getByRole("button", { name: "Revisar ahora" }).click();
await card.getByText("Recibiendo").waitFor();
await card.getByRole("button", { name: "Desconectar" }).click();
await page.getByRole("alertdialog").getByRole("button", { name: "Desconectar" }).click();
await card.getByRole("button", { name: "Conectar formularios de Google" }).waitFor();
check("desconectado ya no recibe", (await send(lead("d", 2))).status === 403 && (await contacts(2)).length === 0);
check("sin errores en pantalla", errors.length === 0, errors);
await sql.end();
await browser.close();
console.log(failures ? `\n${failures} fallas` : "\nTodo en orden");
process.exit(failures ? 1 : 0);

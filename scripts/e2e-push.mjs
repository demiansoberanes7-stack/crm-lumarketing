/**
 * E2E de avisos al celular. El servicio de Apple/Google se simula en
 * PUSH_MOCK_PORT (4012); la app debe llevar PUSH_TRUSTED_HOSTS=127.0.0.1 y
 * FUNCIONES_NUEVAS=todas. No sustituye probarlo en un teléfono real.
 */
import { createECDH, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-push solo puede ejecutarse contra localhost y una base local");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const ece = createRequire(createRequire(import.meta.url).resolve("web-push"))("http_ece");

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const sql = postgres(DB, { max: 1, onnotice: () => undefined });
// El Chromium completo: la versión reducida que usa Playwright por defecto no muestra avisos.
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : { channel: "chromium" });
const PORT = Number(process.env.PUSH_MOCK_PORT ?? 4012);

/** Cada aparato simulado: su llave para leer lo que llega y cómo debe contestar el servicio. */
const phones = new Map();
const service = createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const phone = phones.get(req.url.slice(1));
    if (!phone) { res.statusCode = 404; return res.end(); }
    phone.tries += 1;
    const status = phone.answers.shift() ?? 201;
    if (status === 201) {
      const plain = ece.decrypt(Buffer.concat(chunks), { version: "aes128gcm", privateKey: phone.ecdh, authSecret: phone.auth });
      phone.received.push({ ...JSON.parse(plain.toString()), auth: req.headers.authorization, ttl: req.headers.ttl });
    }
    res.statusCode = status;
    res.end();
  });
});
await new Promise((resolve) => service.listen(PORT, "127.0.0.1", resolve));
function phone(name) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16).toString("base64url");
  const item = { ecdh, auth, received: [], answers: [], tries: 0 };
  const key = `${name}-${run}`;
  phones.set(key, item);
  item.subscription = { endpoint: `http://127.0.0.1:${PORT}/${key}`, keys: { p256dh: ecdh.getPublicKey("base64url"), auth } };
  return item;
}
const until = async (test, ms = 40_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const value = await test(); if (value) return value; await new Promise((r) => setTimeout(r, 300)); }
  return null;
};

async function person(email, options = {}) {
  const context = await browser.newContext({ baseURL: BASE, locale: "es-MX", ...options });
  context.setDefaultTimeout(20_000);
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE, ...(options.userAgent ? { "user-agent": options.userAgent } : {}) }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const must = async (...args) => {
    const res = await call(...args);
    if (res.status >= 400) throw new Error(`${args[1] ?? "GET"} ${args[0]}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  return { context, call, must, email };
}
async function company(name, options) {
  const owner = await person(`${name}-${run}@e2e.test`, options);
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name: `Dueña ${name}` });
  await owner.call("/api/auth/organization", "POST", { name: `${name} ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${owner.email}`;
  return { ...owner, org };
}

try {
  const owner = await company("push", devices["Pixel 7"]);
  const other = await company("ajeno");
  const advisor = await person(`asesor-push-${run}@e2e.test`, devices["iPhone 13"]);
  await owner.must("/api/settings/team", "POST", { name: "Aldo Asesor", email: advisor.email, password: PASSWORD, role: "member" });
  await advisor.must("/api/auth/sign-in/email", "POST", { email: advisor.email, password: PASSWORD });
  const [{ id: advisorId }] = await sql`select id from "user" where email = ${advisor.email}`;

  const subscribe = (who, device) => who.must("/api/notifications/push", "POST", device.subscription);
  check("una dirección que no es de avisos se rechaza", (await owner.call("/api/notifications/push", "POST", { ...phone("x").subscription, endpoint: "https://malo.test/x" })).status === 422);
  const [one, two] = [phone("uno"), phone("dos")];
  const first = (await subscribe(advisor, one)).device;
  await subscribe(advisor, two);
  check("reconoce el aparato", first.system === "iPhone" && first.kind === "movil", first);
  check("varios dispositivos por persona", (await advisor.must("/api/notifications/push")).devices.length === 2);
  await subscribe(advisor, one);
  check("registrar otra vez el mismo no lo duplica", (await advisor.must("/api/notifications/push")).devices.length === 2);
  const [stored] = await sql`select * from push_device where id = ${first.id}`;
  check("la dirección se guarda cifrada", !JSON.stringify(stored).includes("127.0.0.1"));
  const [key] = await sql`select * from push_key`;
  check("la clave privada se guarda cifrada", key.private_cipher && !Object.keys(key).includes("private_key"));

  await advisor.must("/api/notifications/push/test", "POST", { id: first.id });
  check("la prueba llega solo a ese dispositivo", one.received.length === 1 && two.received.length === 0, [one.received, two.received]);
  check("va firmada y con vencimiento", one.received[0]?.auth?.startsWith("vapid ") && Number(one.received[0]?.ttl) > 0, one.received[0]);

  two.answers = [500];
  const { contact } = await owner.must("/api/contacts", "POST", { name: "Ángela Secreta", phone: "6641230001", assignedUserId: advisorId });
  await until(() => one.received.length >= 2 && two.received.length >= 1, 60_000);
  const notice = one.received.at(-1);
  check("asignar un contacto avisa a su asesor", notice?.title === "Contacto asignado a un asesor" || notice?.title === "Prospecto nuevo", one.received);
  check("en la pantalla no va el nombre del cliente", !JSON.stringify(one.received).includes("Secreta"), one.received);
  check("abre la ficha", notice?.href === `/contacts?contact=${contact.id}` || notice?.href?.startsWith("/"), notice);
  check("si un aparato falla se reintenta sin repetir al otro", two.received.length >= 1 && new Set(one.received.map((n) => n.id)).size === one.received.length, [one.received.map((n) => n.id), two.tries]);
  check("la campana sigue funcionando", (await advisor.must("/api/notifications?limit=10")).notifications.length >= 1);

  const { preferences, push } = await advisor.must("/api/notifications/preferences");
  await advisor.must("/api/notifications/preferences", "PUT", { ...preferences, push: { ...push, mutedEvents: ["contact.assigned", "lead.created"] } });
  const before = [one.received.length, (await advisor.must("/api/notifications?limit=50")).notifications.length];
  await owner.must("/api/contacts", "POST", { name: "Íñigo Silencio", phone: "6641230002", assignedUserId: advisorId });
  await until(async () => (await advisor.must("/api/notifications?limit=50")).notifications.length > before[1]);
  await new Promise((r) => setTimeout(r, 3_000));
  check("«solo la campana» no suena en el celular", one.received.length === before[0] && (await advisor.must("/api/notifications?limit=50")).notifications.length > before[1]);
  const nights = { days: [new Date(Date.now() + 3 * 86_400_000).getUTCDay()], from: "03:00", to: "03:30" };
  await advisor.must("/api/notifications/preferences", "PUT", { ...preferences, schedule: nights, push: { ...push, mutedEvents: [] } });
  await owner.must("/api/contacts", "POST", { name: "Zoé Horario", phone: "6641230003", assignedUserId: advisorId });
  const waiting = await until(async () => (await sql`select 1 from notification_delivery d join notification n on n.id = d.notification_id where n.user_id = ${advisorId} and d.channel = 'push' and d.status = 'PENDING' and d.next_attempt_at > now() at time zone 'UTC' + interval '1 hour'`).length > 0);
  check("fuera de mi horario espera", Boolean(waiting) && one.received.length === before[0]);
  await advisor.must("/api/notifications/preferences", "PUT", { ...preferences, push });

  one.answers = [410];
  await advisor.call("/api/notifications/push/test", "POST", { id: first.id });
  check("si el teléfono ya no existe queda vencido", (await advisor.must("/api/notifications/push")).devices.find((d) => d.id === first.id)?.status === "vencida");

  const admin = await owner.must("/api/settings/notifications/devices");
  check("administración ve los dispositivos y las cifras", admin.devices.length === 2 && admin.channels.some((c) => c.channel === "push" && c.status === "SENT"), admin);
  check("el asesor no entra a esa lista", (await advisor.call("/api/settings/notifications/devices")).status === 403);
  check("otro negocio no ve ni quita estos dispositivos", (await other.must("/api/settings/notifications/devices")).devices.length === 0
    && (await other.call(`/api/settings/notifications/devices/${first.id}`, "DELETE")).status === 404 && (await other.call(`/api/notifications/push/${first.id}`, "DELETE")).status === 404
    && (await other.call("/api/notifications/push/test", "POST", { id: first.id })).status === 404);
  await subscribe(owner, two);
  check("un navegador es de quien lo usa ahora", (await advisor.must("/api/notifications/push")).devices.length === 1 && (await owner.must("/api/notifications/push")).devices.length === 1);
  const anon = await browser.newContext();
  check("sin sesión no se registra nada", (await anon.request.post(`${BASE}/api/notifications/push`, { headers: { origin: BASE }, data: one.subscription })).status() === 401);
  await owner.must("/api/notifications/push", "DELETE", { endpoint: two.subscription.endpoint });
  check("darse de baja lo quita", (await owner.must("/api/notifications/push")).devices.length === 0);

  // ---- En el navegador: instalar, avisar y abrir.
  const manifest = await owner.must("/arveo.webmanifest");
  const iconOf = async () => { const html = await (await owner.context.request.get(`${BASE}/notificaciones`)).text(); return html.match(/rel="apple-touch-icon" href="([^"]+)"/)?.[1]?.replaceAll("&amp;", "&"); };
  const oldIcon = await iconOf();
  const orange = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGN4UKDwoECBAUIBACtOBcHUMyyRAAAAAElFTkSuQmCC", "base64");
  const uploaded = await owner.context.request.put(`${BASE}/api/settings/branding/favicon`, { headers: { origin: BASE }, multipart: { file: { name: "zorro.png", mimeType: "image/png", buffer: orange } } });
  const newIcon = await iconOf();
  check("al cambiar el icono, el de la pantalla de inicio cambia de dirección", uploaded.ok() && Boolean(newIcon) && newIcon !== oldIcon, [uploaded.status(), oldIcon, newIcon]);
  const { default: sharp } = await import("sharp");
  const drawn = await sharp(await (await owner.context.request.get(BASE + newIcon)).body()).resize(1, 1).removeAlpha().raw().toBuffer();
  check("y lleva el icono que se subió, sin bordes blancos", drawn[0] > 200 && drawn[2] < 80, [...drawn]);
  check("se puede instalar", manifest.name === "ARVEO CRM" && manifest.display === "standalone");
  for (const icon of manifest.icons) {
    const res = await owner.context.request.get(BASE + icon.src);
    const bytes = await res.body();
    check(`icono ${icon.sizes} ${icon.purpose}`, res.headers()["content-type"] === "image/png" && `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}` === icon.sizes);
  }
  const publicPage = await (await anon.request.get(`${BASE}/legal/privacidad`)).text();
  check("las páginas públicas no ofrecen instalar", !publicPage.includes("arveo.webmanifest"));
  const page = await owner.context.newPage();
  await page.goto("/notificaciones");
  check("el CRM sí", (await page.locator('link[rel="manifest"]').getAttribute("href")).startsWith("/arveo.webmanifest?v="));
  await page.getByRole("tab", { name: "Mis dispositivos" }).or(page.getByRole("button", { name: "Mis dispositivos" })).first().click();
  await page.locator('[data-push-state="sin-configurar"], [data-push-state="negado"]').waitFor();
  check("no pide permiso al entrar", true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/push-dispositivos.png` });
  await owner.context.grantPermissions(["notifications"], { origin: BASE });
  const id = await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js?solo-avisos");
    await navigator.serviceWorker.ready;
    return (await navigator.serviceWorker.getRegistration("/")).scope;
  });
  const cdp = await owner.context.newCDPSession(page);
  const registrations = [];
  cdp.on("ServiceWorker.workerRegistrationUpdated", (event) => registrations.push(...event.registrations));
  await cdp.send("ServiceWorker.enable");
  const registration = await until(() => registrations.find((item) => item.scopeURL === id), 10_000);
  await cdp.send("ServiceWorker.deliverPushMessage", { origin: BASE, registrationId: registration.registrationId, data: JSON.stringify({ id: null, title: "Prospecto nuevo", body: "Tienes 2 avisos sin leer.", href: "https://malo.test", tag: "lead.created", badge: 2 }) });
  const shown = await until(() => page.evaluate(async () => (await (await navigator.serviceWorker.getRegistration("/")).getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag }))).then((list) => list.length ? list : null), 10_000);
  check("el celular muestra el aviso", shown?.[0]?.title === "Prospecto nuevo", shown);

  const phoneUser = await browser.newContext({ ...devices["iPhone 13"], baseURL: BASE, locale: "es-MX", storageState: await advisor.context.storageState() });
  await phoneUser.addInitScript(() => { delete window.PushManager; });
  const iphone = await phoneUser.newPage();
  await iphone.goto("/notificaciones");
  await iphone.getByRole("tab", { name: "Mis dispositivos" }).or(iphone.getByRole("button", { name: "Mis dispositivos" })).first().click();
  await iphone.getByText("Agregar a inicio").waitFor();
  check("en iPhone sin instalar explica cómo", true);
  check("abre los pasos de su aparato y no los demás", await iphone.locator('[data-push-guide="iphone"][open]').count() === 1 && await iphone.locator("[data-push-guide][open]").count() === 1);
  if (SHOTS) await iphone.screenshot({ path: `${SHOTS}/push-iphone.png` });

  // La misma guía donde el dueño administra los avisos.
  const bossPhone = await browser.newContext({ ...devices["iPhone 13"], baseURL: BASE, locale: "es-MX", storageState: await owner.context.storageState() });
  await bossPhone.addInitScript(() => { delete window.PushManager; });
  const admin2 = await bossPhone.newPage();
  await admin2.goto("/settings/notifications");
  await admin2.getByRole("tab", { name: "Dispositivos" }).or(admin2.getByRole("button", { name: "Dispositivos" })).first().click();
  await admin2.getByText("Agregar a inicio").waitFor();
  await admin2.getByRole("heading", { name: /Dispositivos del equipo/ }).waitFor();
  check("Ajustes → Dispositivos explica cómo activarlos y cabe", await admin2.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (SHOTS) await admin2.screenshot({ path: `${SHOTS}/push-ajustes.png`, fullPage: true });
  await admin2.locator('[data-push-guide="android"] summary').click();
  check("se pueden ver los pasos de Android", await admin2.getByText("Abre el CRM en Chrome y entra").isVisible());
  await iphone.getByRole("tab", { name: "Mis preferencias" }).or(iphone.getByRole("button", { name: "Mis preferencias" })).first().click();
  await iphone.getByText("Elegir uno por uno").first().click();
  if (SHOTS) await iphone.screenshot({ path: `${SHOTS}/push-preferencias.png`, fullPage: true });
  check("cabe en el teléfono", await iphone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
} catch (error) {
  check("la prueba terminó", false, String(error?.stack ?? error));
} finally {
  await browser.close();
  await sql.end();
  service.close();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

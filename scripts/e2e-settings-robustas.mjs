/**
 * E2E de Configuración: que cada pantalla abra, guarde lo que dice, no pise lo
 * guardado cuando la lectura falla y no finja éxitos. Incluye la firma de
 * Zernio y los reintentos de los webhooks de salida.
 *
 * Levanta un Zernio y un destino de webhooks falsos en el puerto 3399.
 * La app debe correr con:
 *   ZERNIO_BASE_URL=http://localhost:3399/api/v1  WEBHOOK_TRUSTED_HOSTS=localhost
 *   CHANNELS con messenger e instagram · AGENDA=on
 */
import { aceptarConfirmaciones } from "./lib/confirmaciones.mjs";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
assert(["localhost", "127.0.0.1"].includes(new URL(BASE).hostname), "solo contra localhost");
const FAKE_PORT = 3399;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Zernio y destino falsos ---------- */
const zernio = { webhooks: [], secrets: {}, failUpdate: false, accounts: [] };
const hits = [];
let destinoStatus = 200;
const fake = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const json = (status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.url === "/destino") {
    hits.push({ delivery: req.headers["x-webhook-delivery"], raw });
    return json(destinoStatus, {});
  }
  const path = req.url.replace("/api/v1", "").split("?")[0];
  if (req.headers.authorization === "Bearer sk_muerta_9999" && path !== "/inbox/conversations") {
    return json(401, { error: "Invalid, revoked or expired API key or OAuth access token." });
  }
  if (path === "/accounts") return json(200, { accounts: zernio.accounts });
  if (path === "/webhooks/settings" && req.method === "GET") return json(200, { webhooks: zernio.webhooks });
  if (path === "/webhooks/settings") {
    if (zernio.failUpdate) return json(500, { error: "caído" });
    const body = JSON.parse(raw);
    let hook = zernio.webhooks.find((w) => w._id === body.webhookId);
    if (!hook) zernio.webhooks.push((hook = { _id: `wh_${zernio.webhooks.length + 1}` }));
    const { secret, webhookId: _ignored, ...rest } = body;
    Object.assign(hook, { isActive: true, ...rest });
    if (secret) zernio.secrets[hook._id] = secret;
    return json(200, { webhook: hook });
  }
  if (path === "/webhooks/logs") return json(200, { logs: [] });
  return json(200, { data: [], conversations: [] });
});
await new Promise((r) => fake.listen(FAKE_PORT, r));

const browser = await chromium.launch();
const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, viewport: { width: 1280, height: 900 } });
context.setDefaultTimeout(45_000);
const page = await context.newPage();
await aceptarConfirmaciones(page);
const problems = [];
page.on("pageerror", (e) => problems.push(`${page.url()} · ${e.message}`));
page.on("response", (r) => { if (r.status() >= 500) problems.push(`${page.url()} · ${r.status()} ${r.url()}`); });

const api = (method, url, data) => context.request.fetch(url, { method, data, headers: { origin: BASE } });
const okJson = async (res) => { assert(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`); return res.json(); };
const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); };
let webhookId;

try {
  const email = process.env.E2E_OWNER_EMAIL ?? "e2e@zorro.test";
  const password = process.env.E2E_OWNER_PASSWORD ?? "password-e2e-123";
  let auth = await api("POST", "/api/auth/sign-up/email", { email, password, name: "Ajustes E2E" });
  if (!auth.ok()) auth = await api("POST", "/api/auth/sign-in/email", { email, password });
  assert(auth.ok(), `login → ${auth.status()}`);

  /* 1 · Todas las pantallas abren sin errores */
  const pages = ["branding", "business", "modules", "inventory", "ficha", "roles", "pipelines", "consents", "connections",
    "integrations", "portales", "email", "calendar", "webhooks", "diagnostics", "data-cleanup", "whatsapp", "whatsapp/meta",
    "messenger", "instagram", "tiktok", "mercado-libre", "webchat", "marketing", "google", "google-business", "intel", "ads", "waha", "performance", "agent"];
  for (const p of pages) {
    const res = await page.goto(`/settings/${p}`);
    if (res.status() !== 200) problems.push(`/settings/${p} → ${res.status()}`);
    // El canal de eventos (SSE) queda abierto: «networkidle» no llega nunca.
    await page.waitForFunction(() => document.querySelector("main")?.innerText.trim() && !/Cargando/.test(document.body.innerText), null, { timeout: 25_000 })
      .catch(() => problems.push(`/settings/${p} → se quedó en «Cargando»`));
    await shot(p.replace("/", "-"));
  }
  assert.deepEqual(problems, [], "pantallas con errores");
  console.log(`OK: ${pages.length} pantallas abren sin errores`);

  /* 2 · Guardar y volver a leer */
  await page.goto("/settings/business");
  await page.locator("#bs-company").fill("Inmobiliaria E2E");
  await page.locator("#bs-commission").fill("4.25");
  await page.getByRole("button", { name: "Guardar datos de empresa" }).click();
  await page.getByText("Datos guardados correctamente").waitFor();
  await page.reload();
  await page.locator("#bs-company").waitFor();
  assert.equal(await page.locator("#bs-company").inputValue(), "Inmobiliaria E2E");
  assert.equal(await page.locator("#bs-commission").inputValue(), "4.25");

  await page.goto("/settings/inventory");
  await page.getByText("Catálogo sencillo de productos").click();
  await page.getByRole("button", { name: "Guardar" }).click();
  await page.getByText("Configuración guardada.").waitFor();
  assert.equal((await okJson(await api("GET", "/api/settings/inventory"))).mode, "productos");
  await okJson(await api("PATCH", "/api/settings/inventory", { mode: "ambos" }));

  await page.goto("/settings/ficha");
  await page.locator("#design-headerText").fill("Encabezado E2E");
  await page.getByRole("button", { name: "Guardar" }).click();
  await page.getByText("Configuración guardada.").waitFor();
  await page.reload();
  await page.locator("#design-headerText").waitFor();
  assert.equal(await page.locator("#design-headerText").inputValue(), "Encabezado E2E");

  await page.goto("/settings/branding");
  await page.locator("#brand-currency").selectOption("USD");
  await page.getByRole("button", { name: "Guardar marca" }).click();
  await page.getByText("Marca guardada ✓").waitFor();
  assert.equal((await okJson(await api("GET", "/api/settings/branding"))).branding.currency, "USD");
  await page.locator("#brand-currency").selectOption("MXN");
  await page.getByRole("button", { name: "Guardar marca" }).click();
  await page.getByText("Marca guardada ✓").waitFor();
  console.log("OK: empresa, inventario, fichas y marca conservan lo guardado");

  /* 3 · Lectura fallida = sin formulario que pise los datos */
  for (const [screen, endpoint] of [["business", "business"], ["branding", "branding"], ["inventory", "inventory"], ["ficha", "ficha-design"], ["modules", "modules"], ["webhooks", "webhooks"]]) {
    const url = `**/api/settings/${endpoint}`;
    await page.route(url, (route) => route.fulfill({ status: 503, body: "{}" }));
    await page.goto(`/settings/${screen}`);
    await page.getByRole("button", { name: "Reintentar" }).waitFor();
    assert.equal(await page.getByRole("button", { name: /^Guardar/ }).count(), 0, `${screen} deja guardar sin haber leído`);
    await page.unroute(url);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await page.getByRole("button", { name: "Reintentar" }).waitFor({ state: "detached" });
  }
  problems.length = 0;
  console.log("OK: una lectura fallida ofrece reintentar y no deja sobrescribir");

  /* 4 · Firma de Zernio */
  for (const [channel, accountRef] of [["messenger", "acc_fb"], ["instagram", "acc_ig"]]) {
    await okJson(await api("PUT", `/api/settings/${channel}`, { source: "zernio", accountRef, token: "sk_e2e_1234" }));
  }
  const { messengerUrl } = await okJson(await api("GET", "/api/settings/webhook"));
  zernio.webhooks.push({ _id: "wh_1", name: "CRM", url: messengerUrl, events: ["message.received", "message.sent"], isActive: true });
  let n = 0;
  const deliver = (platform, id, secret) => {
    const raw = JSON.stringify({ id: `evt_${Date.now()}_${n++}`, event: "message.read", account: { id, platform } });
    const headers = { "content-type": "application/json" };
    if (secret) headers["x-zernio-signature"] = createHmac("sha256", secret).update(raw).digest("hex");
    return fetch(messengerUrl, { method: "POST", headers, body: raw }).then((r) => r.status);
  };
  assert.equal(await deliver("facebook", "acc_fb"), 200, "sin firma activa debe entrar");

  zernio.failUpdate = true;
  await page.goto("/settings/messenger");
  await page.getByRole("button", { name: "Activar firma" }).click();
  await page.locator('p[role="alert"].text-destructive').first().waitFor();
  assert.equal(await deliver("facebook", "acc_fb"), 200, "si Zernio falla, los mensajes deben seguir entrando");
  zernio.failUpdate = false;

  await page.getByRole("button", { name: "Activar firma" }).click();
  await page.getByText("Firma activada en Zernio y en el CRM.").waitFor();
  const secret = zernio.secrets.wh_1;
  assert(secret?.length === 64, "Zernio no recibió la clave");
  assert.deepEqual(zernio.webhooks[0].events, ["message.received", "message.sent"], "no debe tocar los eventos suscritos");
  for (const [platform, id] of [["facebook", "acc_fb"], ["instagram", "acc_ig"]]) {
    assert.equal(await deliver(platform, id, secret), 200, `${platform} firmado`);
    assert.equal(await deliver(platform, id), 401, `${platform} sin firma`);
    assert.equal(await deliver(platform, id, "otra-clave"), 401, `${platform} con otra clave`);
  }
  await shot("messenger-firmado");
  // Volver a guardar sin escribir la key no pierde ni la key ni la firma.
  await page.reload();
  await page.getByRole("button", { name: "Probar y guardar" }).click();
  await page.getByText("Conexión guardada ✓").waitFor();
  assert.equal((await okJson(await api("GET", "/api/settings/messenger"))).connection.hasWebhookSecret, true);
  assert.equal(await deliver("facebook", "acc_fb"), 401, "guardar de nuevo quitó la firma");
  // La llave de Instagram muere: se dice cuál es y Messenger no se toca.
  await okJson(await api("DELETE", "/api/settings/instagram"));
  await okJson(await api("PUT", "/api/settings/instagram", { source: "zernio", accountRef: "acc_ig", token: "sk_muerta_9999" }));
  await page.reload();
  await page.getByRole("button", { name: "Activar firma" }).click();
  await page.getByText(/ya no acepta la API key guardada en Instagram \(termina en 9999\)/).waitFor();
  await shot("firma-llave-revocada");
  assert.equal(zernio.secrets.wh_1, secret, "no debe cambiar la clave de Messenger");
  assert.equal(await deliver("facebook", "acc_fb", secret), 200, "Messenger debe seguir entrando");
  // Si la llave de Messenger maneja esa cuenta, se arregla solo.
  zernio.accounts = [{ _id: "acc_ig", platform: "instagram" }];
  await page.getByRole("button", { name: "Activar firma" }).click();
  await page.getByText("Firma activada en Zernio y en el CRM.").waitFor();
  assert.equal((await okJson(await api("GET", "/api/settings/instagram"))).connection.status, "connected");
  assert.equal(await deliver("instagram", "acc_ig", secret), 200);
  assert.equal(await deliver("instagram", "acc_ig"), 401);
  // Otra cuenta exige su propia key.
  assert.equal((await api("PUT", "/api/settings/messenger", { source: "zernio", accountRef: "otra" })).status(), 422);
  problems.length = 0;
  console.log("OK: la firma se activa en los dos lados, protege ambos canales y no se pierde al guardar");

  /* 5 · Webhook de salida: falla, se reintenta solo y llega una vez */
  destinoStatus = 500;
  webhookId = (await okJson(await api("POST", "/api/settings/webhooks", {
    name: "Destino E2E", url: `http://localhost:${FAKE_PORT}/destino`, events: ["contact.created"],
  }))).webhookId;
  await okJson(await api("POST", "/api/contacts", { name: "Reintento", phone: `52155${String(Date.now()).slice(-8)}` }));
  while (hits.length === 0) await sleep(200);
  destinoStatus = 200;
  await page.goto("/settings/webhooks");
  await page.getByTitle("Ver entregas").click();
  await page.getByText("Se reintentará").waitFor();
  for (let i = 0; hits.length < 2 && i < 200; i++) await sleep(250);
  assert.equal(hits.length, 2, "no hubo reintento");
  assert.equal(hits[0].delivery, hits[1].delivery, "el reintento debe llevar el mismo identificador");
  assert.equal(hits[0].raw, hits[1].raw, "el reintento debe llevar el mismo cuerpo");
  await sleep(500);
  const { deliveries } = await okJson(await api("GET", `/api/settings/webhooks/${webhookId}/deliveries`));
  assert.equal(deliveries[0].status, "delivered");
  assert.equal(deliveries[0].attempts, 2);

  // La pantalla explica el fallo y conserva el error al fallar una acción.
  destinoStatus = 404;
  await page.getByTitle("Probar envío").click();
  await page.getByText(/No se entregó: HTTP 404/).waitFor();
  await shot("webhooks-fallo");
  await page.route(`**/api/settings/webhooks/${webhookId}`, (route) => route.fulfill({ status: 500, body: "{}" }));
  await page.getByTitle("Pausar").click();
  await page.getByText("No se pudo cambiar el estado del webhook").waitFor();
  await sleep(800);
  assert(await page.getByText("No se pudo cambiar el estado del webhook").isVisible(), "el error se borró solo");
  await page.unroute(`**/api/settings/webhooks/${webhookId}`);
  await page.getByTitle("Editar").click();
  await page.locator("#wh-url").fill("http://no-seguro.com/x");
  await page.getByRole("dialog").getByRole("button", { name: "Guardar" }).click();
  await page.getByRole("dialog").getByRole("alert").waitFor();
  await shot("webhooks-editar");
  console.log("OK: los webhooks de salida se reintentan desde la base y la pantalla dice la verdad");

  /* 6 · Conexiones y desconexiones honestas */
  await page.goto("/settings/connections");
  await page.getByText("Cuenta: acc_fb").waitFor();
  assert.equal(await page.getByRole("heading", { name: "Mercado Libre" }).count(), 1, "Mercado Libre repetido");
  const meta = page.locator("article", { hasText: "WhatsApp · Meta" });
  assert.equal(await meta.locator("svg.text-success-text").count(), 0, "palomita verde sin configurar");
  await page.goto("/settings/intel");
  await page.route("**/api/settings/intel", (route) => route.request().method() === "DELETE" ? route.fulfill({ status: 500, body: "{}" }) : route.fallback());
  await page.getByRole("button", { name: "Eliminar todas las credenciales" }).click();
  await page.getByText("Siguen guardadas").waitFor();
  console.log("OK: Conexiones y desconectar muestran el estado real");
} finally {
  if (webhookId) await api("DELETE", `/api/settings/webhooks/${webhookId}`).catch(() => {});
  for (const c of ["messenger", "instagram"]) await api("DELETE", `/api/settings/${c}`).catch(() => {});
  await browser.close();
  fake.close();
}

/**
 * Cada formulario público crea un prospecto en Prospectos, sin pasar por Clientes.
 * Guion: tests/e2e/us-prospectos.md
 *
 * Requiere la app local con una BD de pruebas VACÍA, GLOBAL_CHANNEL=on y
 * ALLOW_SIGNUP=true. PORTAFOLIO_DIR apunta a una copia de portafolio-propiedades
 * y prueba su página real; sin él se prueba la misma petición que ella hace.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-formularios-web solo puede ejecutarse contra localhost");
}
const DIR = process.env.PORTAFOLIO_DIR;
const SHOTS = process.env.SCREENSHOT_DIR;
const SITE = "http://localhost:3199";
const PASSWORD = "password-e2e-123";
let failures = 0;
function check(name, ok, details) {
  if (!ok) failures++;
  console.log(`${ok ? "  OK  " : "  FAIL"} ${name}${ok || details === undefined ? "" : ` — ${JSON.stringify(details)?.slice(0, 500)}`}`);
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg" };
const site = DIR && createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, SITE).pathname);
  const file = path.join(DIR, path.normalize(pathname === "/" ? "/index.html" : pathname));
  const body = file.startsWith(path.resolve(DIR)) ? await readFile(file).catch(() => null) : null;
  if (!body) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  // La página publicada apunta al CRM real: aquí solo puede hablar con el local.
  res.end(file.endsWith("crm.js") ? String(body).replace("https://lumarketing.digital", BASE) : body);
}).listen(3199);

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}
);
try {
  const context = await browser.newContext();
  const call = async (url, method = "GET", data) => {
    const response = await context.request.fetch(`${BASE}${url}`, { method, data, headers: { origin: BASE } });
    const json = await response.json().catch(() => null);
    if (!response.ok()) throw new Error(`${method} ${url}: ${response.status()} ${JSON.stringify(json)}`);
    return json;
  };
  await call("/api/auth/sign-up/email", "POST", { email: "formularios@zorro.test", password: PASSWORD, name: "Dueña" });
  const org = (await call("/api/settings/organizations")).organizations[0].id;
  const me = (await call("/api/members")).members[0].userId;

  const arrives = async (title, name, noteText) => {
    const find = async (estado) => (await call(`/api/contacts?estado=${estado}&q=${encodeURIComponent(name)}`)).contacts.find((c) => c.name === name);
    let contact;
    for (let i = 0; i < 40 && !contact; i++) {
      contact = await find("prospecto");
      if (!contact) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    check(`${title}: está en Prospectos`, Boolean(contact));
    check(`${title}: no está en Clientes`, !(await find("cliente")));
    if (contact) check(`${title}: conserva lo que escribió`, JSON.stringify(await call(`/api/contacts/${contact.id}/notes`)).includes(noteText));
  };

  // Sin sesión del CRM, como cualquier visitante.
  const visitor = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await visitor.route(/^https?:\/\/(?!localhost)/, (route) => route.abort());
  const fill = async (form, values) => {
    for (const [name, value] of Object.entries(values)) {
      const field = form.locator(`[name="${name}"]`);
      if (await field.evaluate((el) => el.tagName === "SELECT")) await field.selectOption(value);
      else await field.fill(value);
    }
    for (const box of await form.locator("input[type=checkbox]:visible").all()) await box.check();
  };
  const buy = { correo: "visita@example.com", tipoCredito: "Infonavit", presupuesto: "$1.5M - $2.5M MXN", zonaInteres: "Zona Río" };

  console.log("Portafolio");
  const lead = (data) => fetch(`${BASE}/api/lumark-connect/v1/site/leads`, {
    method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify(data),
  });
  if (site) {
    const page = await visitor.newPage();
    await page.goto(SITE);
    const form = page.locator("#contact-form");
    const status = form.locator(".form-status");
    await fill(form, { nombre: "Pedro Sin Conexión", telefono: "6641110100", ...buy });
    await form.locator("[type=submit]").click();
    await status.filter({ hasText: "No pudimos enviar" }).waitFor();
    check("sin conexión creada, avisa y no dice «Gracias»", !/gracias/i.test(await status.innerText()));
  }
  const { channel } = await call("/api/settings/global-channel", "POST", { name: "Portafolio", siteUrl: `${SITE}/` });
  await call("/api/catalog", "POST", { name: "Casa Contacto", tipo: "inmueble", price: 100_000_000, caracteristicas: { Ciudad: "Morelia" } });
  await call(`/api/settings/global-channel/${channel.id}/site`, "PUT", {
    contacto: { whatsapp: "443 555 0101" },
    redes: [{ nombre: "Instagram", url: "https://instagram.com/negocio" }, { nombre: "TikTok", url: "https://www.tiktok.com/@negocio" }, { nombre: "YouTube", url: "" }],
  });
  if (site) {
    const page = await visitor.newPage();
    await page.goto(SITE);
    await page.locator("#watsi-inventory-grid [data-item]").first().waitFor();
    const whatsapps = await page.locator("a").evaluateAll((links) => links.map((a) => a.href).filter((href) => /wa\.me|wa\.link|whatsapp\.com/.test(href)));
    check("todos los botones de WhatsApp usan el número de Ajustes", whatsapps.length >= 6 && whatsapps.every((href) => href.startsWith("https://wa.me/524435550101")), whatsapps);
    check("la propiedad abre WhatsApp con su nombre", whatsapps.some((href) => decodeURIComponent(href).includes("Casa Contacto")), whatsapps);
    for (const place of ["#nav-social-links", "#footer-social-links"]) {
      const names = (await page.locator(`${place} a`).allTextContents()).map((name) => name.trim());
      check(`${place} muestra solo las redes con enlace`, names.join() === "Instagram,TikTok", names);
    }
    check("un dato vacío conserva el de la página", (await page.locator('[data-contact="correo"]').first().innerText()).includes("@"));
    if (SHOTS) await page.locator("footer").screenshot({ path: `${SHOTS}/portafolio-pie.png` });
    const form = page.locator("#contact-form");
    const status = form.locator(".form-status");
    await fill(form, { nombre: "Paula Propiedad", telefono: "6641110101", ...buy });
    await form.locator("[type=submit]").click();
    await status.filter({ hasText: "Recibimos tu solicitud" }).waitFor();
    await page.locator('[data-mode="desarrollos"]').first().click();
    check("la página cambia al formulario de asesoría", (await page.locator("#tipo-formulario").inputValue()) === "servicios");
    await fill(form, { nombre: "Ana Asesoría", telefono: "6641110102", detalleAsesoria: "Quiero campañas" });
    if (SHOTS) await form.screenshot({ path: `${SHOTS}/portafolio-asesoria.png` });
    await form.locator("[type=submit]").click();
    await status.filter({ hasText: "Recibimos tu solicitud" }).waitFor();
  } else {
    await lead({ leadType: "propiedad", name: "Paula Propiedad", phone: "6641110101", creditType: buy.tipoCredito, budget: buy.presupuesto, zoneOfInterest: buy.zonaInteres });
    await lead({ leadType: "asesoria_gratuita", name: "Ana Asesoría", phone: "6641110102", notes: "Quiero campañas" });
  }
  await arrives("propiedades", "Paula Propiedad", "Zona Río");
  await arrives("asesoría gratuita", "Ana Asesoría", "Quiero campañas");

  console.log("Web del asesor (Vinculación web)");
  await call("/api/settings/advisor-catalog/configs", "PUT", {
    userId: me, advisorSlug: "duena", visibilityMode: "public", selectionMode: "all", status: "published", headline: "Tu casa",
  });
  const landing = await visitor.newPage();
  await landing.goto(`${BASE}/advisor-web-template/index.html?catalog=${encodeURIComponent(`/api/catalog/public/${org}/duena`)}`);
  const landingForm = landing.locator("#contact-form");
  await fill(landingForm, { nombre: "Luis Landing", telefono: "6641110103", ...buy });
  await landingForm.locator("[type=submit]").click();
  await landingForm.locator(".form-status").filter({ hasText: "Tu solicitud quedó registrada" }).waitFor();
  await arrives("web del asesor", "Luis Landing", "Zona Río");

  console.log("Plugin de WordPress");
  const { credentials, integration } = await call("/api/settings/integrations", "POST", { siteUrl: "http://localhost:8099", environment: "local" });
  const key = JSON.parse(Buffer.from(credentials.connectionKey.slice(6), "base64url").toString()).k;
  const wordpress = (data) => fetch(`${BASE}/api/connect/v1/leads`, {
    method: "POST", headers: { "x-api-key": key, "content-type": "application/json" }, body: JSON.stringify(data),
  });
  check("una conexión nueva recibe formularios sin configurar nada más", integration.permissions.includes("lead.create"));
  check("acepta la solicitud", (await wordpress({ name: "Walter WordPress", phone: "6641110104", message: "Busco terreno", consent: true })).status === 201);
  await arrives("WordPress", "Walter WordPress", "Busco terreno");
  check("con campaña también se acepta", (await wordpress({ name: "Wanda Campaña", phone: "6641110105", consent: true, tracking: { utm_source: "facebook", utm_campaign: "wp-e2e", click_id: "clic-wp", click_id_type: "fbclid", path: "/contacto" } })).status === 201);
  const wanda = (await call("/api/contacts?estado=prospecto&q=Wanda")).contacts[0];
  const touches = (await call(`/api/contacts/${wanda.id}/trayecto`)).touches;
  check("WordPress dice de qué campaña llegó", touches[0]?.campaign === "wp-e2e" && JSON.stringify(touches[0].ids).includes("clic-wp"), touches);
} finally {
  await browser.close();
  site?.close();
}
console.log(failures ? `\n${failures} fallos` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

/**
 * E2E de «Agregar propiedad»: elegir a mano o desde un link, leer un anuncio de
 * ejemplo, revisar los datos y las fotos, y guardar. También lo que no se puede leer.
 *
 * Uso: APP_BASE_URL=http://localhost:3101 node scripts/e2e-propiedad-link.mjs
 * La app local necesita ALLOW_SIGNUP=true y LINK_IMPORT_TEST_HOSTS=127.0.0.1.
 * SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { chromium, devices } from "playwright";
import sharp from "sharp";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(BASE).hostname)) throw new Error("e2e-propiedad-link solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
};

// ── Portal de ejemplo ──
const scene = (sky, wall, roof) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="${sky}"/><rect y="640" width="1200" height="260" fill="#7a9a5b"/><rect x="260" y="360" width="680" height="340" fill="${wall}"/><path d="M200 370 600 140 1000 370Z" fill="${roof}"/><rect x="540" y="500" width="120" height="200" fill="#5b4033"/><rect x="340" y="450" width="130" height="110" fill="#cfe6f5"/><rect x="730" y="450" width="130" height="110" fill="#cfe6f5"/></svg>`)).jpeg().toBuffer();
const photos = await Promise.all([["#a9d3ee", "#f1e3cc", "#a4533c"], ["#f3c9a0", "#ffffff", "#444f5a"], ["#c4dcc8", "#d9c2a7", "#6b3b2e"], ["#b9c4e6", "#efe9dd", "#8a5a3b"]].map((colors) => scene(...colors)));
const listing = `<!doctype html><title>Casa en venta en Otay | Portal</title><script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org", "@type": "House", name: "Casa en venta en Otay", description: "Casa de dos plantas con patio amplio, cocina integral y cochera techada.",
  numberOfBedrooms: 3, numberOfBathroomsTotal: 2.5, floorSize: { value: 165, unitCode: "MTK" },
  address: { "@type": "PostalAddress", addressLocality: "Tijuana", addressRegion: "Baja California", streetAddress: "Calle Ejemplo 12" },
  offers: { price: 3250000, priceCurrency: "MXN" }, image: ["/1.jpg", "/rota.jpg", "/2.jpg", "/3.jpg", "/4.jpg"],
})}</script><h1>Casa en venta en Otay</h1><p>2 estacionamientos</p>`;
const portal = createServer((req, res) => {
  const photo = req.url?.match(/^\/(\d)\.jpg$/);
  if (photo) return void res.writeHead(200, { "content-type": "image/jpeg" }).end(photos[Number(photo[1]) - 1]);
  if (req.url === "/casa") return void res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(listing);
  res.writeHead(req.url === "/negada" ? 403 : 404).end();
});
await new Promise((resolve) => portal.listen(0, "127.0.0.1", resolve));
const PORTAL = `http://127.0.0.1:${portal.address().port}`;

const run = Date.now().toString(36);
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", ...iphone });
  context.setDefaultTimeout(20_000);
  await context.route("**/api/events*", (route) => route.abort());
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  await call("/api/auth/sign-up/email", "POST", { email: `link-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña Link" });
  await call("/api/auth/organization", "POST", { name: `Link ${run}` });

  // El aviso flotante de `next dev` tapa los botones en las capturas.
  await context.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.head.insertAdjacentHTML("beforeend", "<style>nextjs-portal{display:none}</style>")));
  const page = await context.newPage();
  const errors = [];
  if (process.env.CONSOLE) page.on("console", (message) => message.type() === "error" && console.log("  ·", message.text().slice(0, 300)));
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = async (name) => { if (SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
  const noOverflow = async (name) => {
    const wide = await page.evaluate(() => [...document.querySelectorAll(".sheet-overlay *")].filter((node) => !node.closest(".form-dialog-pills") && node.getBoundingClientRect().right > window.innerWidth + 1).map((node) => node.className).slice(0, 3));
    check(`${name}: nada se sale de la pantalla`, wide.length === 0, wide);
  };

  // No «networkidle»: con los avisos en vivo la página nunca queda sin conexiones.
  const loaded = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/catalog", { timeout: 60_000 });
  await page.goto("/catalog");
  await loaded;
  const open = async () => {
    const options = page.getByRole("button", { name: "Opciones" });
    if (await options.isVisible() && await options.getAttribute("aria-expanded") !== "true") await options.click();
    await page.getByRole("button", { name: "Agregar propiedad" }).first().click();
  };
  const form = page.getByRole("dialog", { name: "Agregar propiedad", exact: true }).filter({ has: page.locator(".form-dialog-pills") });

  // ── Elegir ──
  await open();
  check("pregunta cómo agregar, con dos opciones", await page.locator("[data-register-option]").count() === 2);
  await shot("elegir");
  await page.locator("[data-register-option=link]").click();
  await page.getByText("Usa anuncios tuyos o con permiso.").waitFor();
  await shot("link");
  await noOverflow("Link");

  // ── Lo que no se puede leer ──
  const input = page.getByLabel("Link del anuncio");
  const read = page.getByRole("button", { name: "Leer link" });
  await input.fill(`${PORTAL}/negada`);
  await read.click();
  const alert = page.getByRole("alert").filter({ hasText: "no permite que el CRM lea" });
  await alert.waitFor();
  await shot("no-se-deja-leer");
  await alert.getByRole("button", { name: "Llenar a mano" }).click();
  await form.waitFor();
  check("a mano empieza vacío", await form.getByLabel("Ciudad").inputValue() === "" && await page.locator("[data-link-review]").count() === 0);
  check("no hay opción de planos", await page.getByText(/planos?\b/i).count() === 0);
  await form.getByRole("button", { name: "Cerrar" }).click();
  for (const url of ["http://169.254.169.254/latest/meta-data", "http://10.0.0.5/", "http://localhost:5432/"]) {
    check(`el servidor no abre ${url}`, (await call("/api/catalog/from-link", "POST", { url })).status === 422 && (await call("/api/catalog/from-link/photo", "POST", { url })).status === 422);
  }

  // ── Desde un link ──
  await open();
  await page.locator("[data-register-option=link]").click();
  await input.fill(`${PORTAL}/casa`);
  await read.click();
  const review = page.locator("[data-link-review]");
  await review.waitFor();
  const aviso = await review.innerText();
  check("dice cuántas fotos trajo y qué no venía", aviso.includes("4 fotos") && /no dice:.*colonia.*terreno/s.test(aviso) && !aviso.includes("recámaras"), aviso);
  check("nada se guarda antes de revisar", (await call("/api/catalog")).json.products.length === 0);
  check("llena ubicación, tipo y precio", await form.getByLabel("Ciudad").inputValue() === "Tijuana" && await form.getByLabel("Tipo de propiedad", { exact: true }).inputValue() === "Casa" && (await form.getByLabel("Precio *").inputValue()).startsWith("3,250,000"), await form.getByLabel("Precio *").inputValue());
  await shot("general");
  await noOverflow("General");
  await form.getByRole("button", { name: "Características" }).click();
  check("llena características y descripción",
    await form.getByLabel("Recámaras").inputValue() === "3" && await form.getByLabel("Baños").inputValue() === "2.5" && await form.getByLabel("Autos").inputValue() === "2" && (await form.locator("#prod-description").inputValue()).startsWith("Casa de dos plantas"));
  check("lo que la página no trae queda vacío", await form.getByLabel("Terreno (m²)").inputValue() === "" && await form.getByLabel("Niveles").inputValue() === "");
  await shot("caracteristicas");
  await noOverflow("Características");
  await form.getByRole("button", { name: "Fotos", exact: true }).click();
  const tiles = form.locator("li img");
  check("las fotos se ven antes de guardar y la rota se salta", await tiles.count() === 4, await tiles.count());
  await shot("fotos");
  await noOverflow("Fotos");
  await form.getByRole("button", { name: "Quitar foto-4.jpg" }).click();
  await form.getByText("3/8 fotos.").waitFor();
  // Mantener presionada una foto y llevarla al primer lugar.
  const box = async (name) => { const { x, y, width, height } = await form.getByLabel(`Mover ${name}`).boundingBox(); return { x: x + width / 2, y: y + height / 2 }; };
  const [from, to] = [await box("foto-3.jpg"), await box("foto-1.jpg")];
  const touch = await context.newCDPSession(page);
  const send = (type, point) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: point ? [point] : [] });
  await send("touchStart", from);
  await page.waitForTimeout(350);
  for (let step = 1; step <= 8; step++) await send("touchMove", { x: from.x + (to.x - from.x) * step / 8, y: from.y + (to.y - from.y) * step / 8 });
  await send("touchEnd");
  await page.waitForTimeout(200);
  const order = await form.locator("[aria-label^=Mover]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label").slice(6)));
  check("arrastrar cambia el orden", order[0] === "foto-3.jpg" && order.length === 3, order);
  await form.getByRole("button", { name: "Publicación" }).click();
  await shot("publicacion");
  await form.getByRole("button", { name: "Guardar propiedad" }).click();
  await form.waitFor({ state: "hidden" });
  const products = (await call("/api/catalog")).json.products;
  const saved = products[0];
  check("guarda la propiedad con sus datos y sus fotos", products.length === 1 && saved.price === 325000000 && saved.images.length === 3 && saved.caracteristicas.Recámaras === "3" && saved.caracteristicas.Ciudad === "Tijuana", saved);

  // ── Fotos de una ficha guardada ──
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: `Editar ${saved.name}` }).click();
  const edit = page.getByRole("dialog", { name: "Editar propiedad" });
  await edit.getByRole("button", { name: "Fotos", exact: true }).click();
  await edit.getByText("3/8 fotos.").waitFor();
  await edit.getByLabel("Agregar fotos").setInputFiles([{ name: "nueva.jpg", mimeType: "image/jpeg", buffer: photos[3] }]);
  await edit.getByText("4/8 fotos.").waitFor();
  check("en una ficha guardada la foto sube al elegirla", (await call(`/api/catalog/${saved.id}/images`)).json.images.length === 4);
  await shot("editar-fotos");
  await noOverflow("Editar fotos");
  if (SHOTS) {
    await page.setViewportSize({ width: 1280, height: 860 });
    await shot("escritorio-fotos");
    await edit.getByRole("button", { name: "General" }).click();
    await shot("escritorio-general");
  }
  check("sin errores de JavaScript", errors.length === 0, errors);
} catch (error) {
  failures += 1;
  console.error("FAIL", error);
} finally {
  await browser.close();
  portal.close();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

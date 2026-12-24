/**
 * Self-test E2E de comportamiento — plantilla web del asesor (Ajustes › Vinculación web).
 * Guion: tests/e2e/us-web-asesor.md.
 *
 * Abre la plantilla real de `public/advisor-web-template` en un iframe, como la
 * página pública, con el catálogo simulado. No necesita la app ni la base.
 *
 * Uso: node scripts/e2e-web-asesor.mjs [carpeta-de-capturas]
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = "http://web-asesor.test";
const PUBLIC_DIR = path.join(import.meta.dirname, "..", "public");
const SHOTS = process.argv[2];
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg" };

const catalog = (changes = {}) => ({
  advisor: {
    displayName: "Lic. Prueba", email: "asesor@example.com", phone: "664 000 0000", bio: "Bio", visitAddress: null,
    photoUrl: "/advisor-web-template/assets/zorrito.jpg",
    socialLinks: { facebook: "https://www.facebook.com/prueba", instagram: "https://hpanel.hostinger.com/x", tiktok: null },
    ...changes.advisor,
  },
  branding: { headline: "ESTAMOS SIEMPRE PARA TI", subtitle: "Sub", description: "Desc", logoUrl: "/advisor-web-template/assets/logocalina.png", ...changes.branding },
  whatsapp: { number: "", ...changes.whatsapp },
  properties: [{ id: "cat_1", name: "Casa de prueba", type: "inmueble", status: "disponible", operation: "Venta", zone: "Tijuana", priceCents: 170000000, currency: "MXN", characteristics: {}, imageUrl: "/advisor-web-template/assets/romano.jpg", ...changes.property }],
});
const catalogs = {
  normal: catalog(),
  whatsapp: catalog({ whatsapp: { number: "5216641112233" } }),
  roto: catalog({ advisor: { photoUrl: "/no-existe.jpg", phone: null, email: null, socialLinks: null }, branding: { logoUrl: "/no-existe.jpg" }, property: { imageUrl: "/no-existe.jpg" } }),
};

let failures = 0;
let checks = 0;
const ok = (name, cond, extra = "") => {
  checks++;
  if (!cond) failures++;
  console.log(`  ${cond ? "✓" : "✗"} ${name}${!cond && extra ? ` — ${extra}` : ""}`);
};

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}
);

async function open(name, viewport = { width: 1440, height: 830 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  page.setDefaultTimeout(8000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== BASE) return route.abort();
    if (url.pathname === "/") {
      const src = `/advisor-web-template/index.html?catalog=${encodeURIComponent(`/api/catalogo/${name}`)}`;
      return route.fulfill({ contentType: "text/html", body: `<iframe src="${src}" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe>` });
    }
    if (url.pathname === "/api/catalogo/error") return route.fulfill({ status: 500, body: "" });
    if (url.pathname.startsWith("/api/catalogo/")) return route.fulfill({ json: catalogs[url.pathname.split("/").pop()] });
    const file = path.join(PUBLIC_DIR, url.pathname);
    if (!file.startsWith(PUBLIC_DIR) || !existsSync(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ contentType: TYPES[path.extname(file)], body: readFileSync(file) });
  });
  await page.goto(BASE);
  const frame = () => page.frames()[1];
  await frame().waitForFunction(() => !document.querySelector(".watsi-inventory-loading")?.textContent.includes("Cargando"));
  return { page, frame };
}

/** ¿La imagen se pintó de verdad? */
const loaded = async (frame, selector) => {
  const image = frame.locator(selector).first();
  // La foto flota sin parar: `scrollIntoViewIfNeeded` esperaría a que se quede quieta.
  await image.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await image.evaluate((el) => new Promise((resolve) => {
    const check = () => (el.complete && el.naturalWidth ? resolve() : setTimeout(check, 50));
    check();
    setTimeout(resolve, 4000);
  }));
  return image.evaluate((el) => el.naturalWidth > 0);
};
const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
const isHome = (frame) => frame.waitForFunction(() => document.querySelector(".watsi-headline")?.textContent.includes("ESTAMOS"), null, { timeout: 5000 }).then(() => true, () => false);

for (const [label, viewport] of [["escritorio", { width: 1440, height: 830 }], ["celular", { width: 390, height: 844 }]]) {
  console.log(`\nIr y volver (${label})`);
  const { page, frame } = await open("normal", viewport);
  ok("la portada muestra la foto del asesor", await loaded(frame(), "[data-business-hero]"));
  await shot(page, `portada-${label}`);
  for (const [name, link] of [["el nombre del asesor", ".properties-header a:first-child"], ["«Inicio»", ".properties-header a:last-child"]]) {
    await frame().locator(".watsi-dev-card a").click();
    await frame().waitForSelector(".detail-contact");
    ok("la tarjeta abre el detalle de la propiedad", (await frame().locator(".detail-copy h2").textContent()) === "Casa de prueba");
    await shot(page, `detalle-${label}`);
    await frame().locator(link).click();
    ok(`${name} vuelve a la web del asesor`, await isHome(frame()), frame().url());
    ok("la foto sigue cargando al volver", await loaded(frame(), "[data-business-hero]"));
    ok("el logotipo sigue siendo el del asesor", (await frame().locator("[data-business-logo]").getAttribute("src")).includes("logocalina"));
    ok("sigue mostrando sus propiedades", (await frame().locator(".watsi-dev-card").count()) === 1);
  }
  await shot(page, `regreso-${label}`);
  await page.close();
}

console.log("\nBotones de contacto");
{
  const { page, frame } = await open("normal");
  const href = (selector) => frame().locator(selector).getAttribute("href");
  ok("WhatsApp usa el teléfono con lada de México", (await href(".whatsapp-float")).startsWith("https://wa.me/526640000000?"), await href(".whatsapp-float"));
  ok("Facebook abre Facebook", (await href("[data-social-facebook]")) === "https://www.facebook.com/prueba");
  ok("un enlace que no es de Instagram no se muestra", !(await frame().locator("[data-social-instagram]").isVisible()));
  ok("una red sin enlace no se muestra", !(await frame().locator("[data-social-tiktok]").isVisible()));
  await page.close();
}
{
  const { page, frame } = await open("whatsapp");
  ok("el WhatsApp configurado gana al teléfono", (await frame().locator(".whatsapp-float").getAttribute("href")).startsWith("https://wa.me/5216641112233?"));
  await page.close();
}

console.log("\nCamino infeliz");
{
  const { page, frame } = await open("roto");
  ok("una foto que no carga usa la de respaldo", await loaded(frame(), "[data-business-hero]"));
  ok("un logotipo que no carga usa el de respaldo", await loaded(frame(), "[data-business-logo]"));
  ok("una propiedad sin foto usa la de respaldo", await loaded(frame(), ".watsi-dev-card img"));
  ok("sin datos de contacto no hay botón de WhatsApp", !(await frame().locator(".whatsapp-float").isVisible()));
  await frame().locator(".watsi-dev-card a").click();
  await frame().waitForSelector(".detail-layout");
  ok("el detalle también usa la de respaldo", await loaded(frame(), ".detail-layout img"));
  await page.close();
}
{
  const { page, frame } = await open("error");
  ok("si el catálogo falla, la foto no sale rota", await loaded(frame(), "[data-business-hero]"));
  ok("si el catálogo falla, lo dice", (await frame().locator(".watsi-inventory-loading").textContent()).includes("No se pudo cargar"));
  await page.close();
}

await browser.close();
console.log(`\n${checks - failures}/${checks} comprobaciones correctas`);
process.exit(failures ? 1 : 0);

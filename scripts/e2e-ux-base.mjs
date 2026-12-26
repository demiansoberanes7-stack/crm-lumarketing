/**
 * E2E de la base común de uso: la confirmación propia, el foco de las ventanas,
 * el buscador que filtra, los estados vacíos con botón y Ajustes en el teléfono.
 *
 * Uso: APP_BASE_URL=http://localhost:3101 node scripts/e2e-ux-base.mjs
 * Requiere la app local con ALLOW_SIGNUP=true. SHOTS=<carpeta> guarda capturas.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo contra localhost");
const run = Date.now().toString(36);
let failures = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "OK  " : "FAIL"} ${label}${ok || !detail ? "" : ` → ${detail}`}`);
  if (!ok) failures++;
};

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 }, locale: "es-MX" });
const page = await context.newPage();
const errors = [];
let native = 0;
page.on("pageerror", (error) => errors.push(error.message));
page.on("dialog", (dialog) => { native++; void dialog.accept(); });
const shot = (name) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null);

async function api(method, path, data) {
  const res = await context.request.fetch(`${BASE}${path}`, { method, data, headers: { origin: BASE } });
  const json = await res.json().catch(() => null);
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${JSON.stringify(json)}`);
  return json;
}

try {
  await api("POST", "/api/auth/sign-up/email", { name: "Base UX", email: `ux-${run}@example.test`, password: "password-e2e-123" });
  await api("POST", "/api/auth/organization", { name: `Base UX ${run}` });
  await page.goto(`${BASE}/suppliers`);
  check("sin proveedores, la pantalla ofrece agregar el primero",
    await page.locator("[data-empty-state]").getByRole("button").waitFor().then(() => true, () => false));

  await api("POST", "/api/suppliers", { name: "Cerrajería Norte" });
  await api("POST", "/api/suppliers", { name: "Pinturas Anáhuac" });
  await page.goto(`${BASE}/suppliers`);
  const card = (name) => page.getByRole("button", { name: `Abrir ficha de ${name}` });
  await card("Pinturas Anáhuac").waitFor();
  const search = page.getByPlaceholder(/Buscar proveedor/);
  await search.fill("Pinturas");
  await card("Cerrajería Norte").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  check("el buscador de proveedores filtra la lista", (await card("Cerrajería Norte").count()) === 0 && (await card("Pinturas Anáhuac").count()) === 1);
  await search.fill("zzz");
  await page.getByRole("button", { name: "Quitar búsqueda" }).click();
  check("una búsqueda vacía se quita con un botón", (await card("Cerrajería Norte").count()) === 1);

  const remove = page.getByRole("button", { name: "Eliminar Pinturas Anáhuac" });
  const dialog = page.getByRole("alertdialog");
  await remove.click();
  await dialog.waitFor();
  await shot("confirmacion");
  check("la pregunta nombra lo que se borra", (await dialog.innerText()).includes("Pinturas Anáhuac"));
  check("en un borrado el foco empieza en Cancelar", (await page.evaluate(() => document.activeElement?.textContent)) === "Cancelar");
  for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
  check("Tab no se sale de la ventana", await page.evaluate(() => Boolean(document.activeElement?.closest("[role=alertdialog]"))));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  check("Escape cancela y no borra", (await card("Pinturas Anáhuac").count()) === 1);
  check("al cerrar, el foco vuelve al botón", (await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) === "Eliminar Pinturas Anáhuac");

  await page.route("**/api/suppliers/*", (route) => (route.request().method() === "DELETE" ? route.abort() : route.continue()));
  await remove.click();
  await dialog.getByRole("button", { name: "Eliminar proveedor" }).click();
  await dialog.getByText("No se pudo eliminar al proveedor").waitFor();
  check("si el borrado falla, se avisa y sigue en la lista", (await card("Pinturas Anáhuac").count()) === 1);
  await dialog.getByRole("button", { name: "Entendido" }).click();
  await page.unroute("**/api/suppliers/*");
  await remove.click();
  await dialog.getByRole("button", { name: "Eliminar proveedor" }).click();
  await card("Pinturas Anáhuac").waitFor({ state: "detached" });
  check("confirmar sí borra", (await api("GET", "/api/suppliers")).suppliers.length === 1);

  await page.goto(`${BASE}/settings/waha`);
  await page.locator('nav[aria-label="Secciones de configuración"] a[aria-current="page"]').waitFor();
  check("una conexión sin pestaña propia enciende Conexiones",
    (await page.locator('nav[aria-label="Secciones de configuración"] a[aria-current="page"]').innerText()) === "Conexiones");
  await page.locator("[data-guided]").getByRole("link", { name: "Conexiones" }).click();
  await page.waitForURL("**/settings/connections");
  check("se regresa a Conexiones con un toque", true);

  await page.goto(`${BASE}/contratos`);
  await page.getByText(/Faltan \d+ campos por llenar/).waitFor();
  const missing = page.locator("details li").first();
  check("los campos que faltan empiezan plegados", !(await missing.isVisible()));
  await page.getByText("Ver cuáles faltan").click();
  check("y se pueden ver", await missing.isVisible());

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/settings/branding`);
  const section = page.getByLabel("Sección de Ajustes");
  await section.selectOption({ label: "Sistema" });
  await page.locator('[data-settings-tab="Diagnóstico"]').click();
  await page.waitForURL("**/settings/diagnostics");
  await page.getByRole("heading", { name: "Diagnóstico y errores" }).waitFor();
  check("en el teléfono, Ajustes se recorre con un selector", (await section.inputValue()) === "Sistema");
  await page.goto(`${BASE}/settings/marketing`);
  await page.getByLabel("Customer ID").waitFor();
  check("Marketing cabe en el teléfono", await page.evaluate(() => { const box = document.querySelector("[data-guided]"); return box.scrollWidth <= box.clientWidth; }));

  check("ninguna ventana del navegador", native === 0, String(native));
  check("sin errores de página", errors.length === 0, errors.join(" | "));
} catch (error) {
  check("el recorrido termina", false, error.message);
} finally {
  await browser.close();
}
console.log(failures ? `${failures} fallos` : "E2E base de UX: OK");
process.exit(failures ? 1 : 0);

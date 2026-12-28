/**
 * E2E de los accesos rápidos que salen al abrir el CRM.
 *
 * Uso: APP_BASE_URL=http://localhost:3101 node scripts/e2e-accesos-rapidos.mjs
 * Requiere la app local con ALLOW_SIGNUP=true. SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(BASE).hostname)) throw new Error("e2e-accesos-rapidos solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const password = "password-e2e-123";
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 };
const errors = [];

async function account(options) {
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", ...options });
  context.setDefaultTimeout(20_000);
  context.setDefaultNavigationTimeout(90_000);
  await context.route("**/api/events*", (route) => route.abort());
  context.on("page", (page) => page.on("pageerror", (error) => errors.push(error.message)));
  const api = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
    return res.json();
  };
  return { context, api };
}
/** Una pestaña nueva es «abrir el CRM» otra vez. */
async function openAt(who, path) {
  const page = await who.context.newPage();
  await page.goto(path);
  return page;
}
const quick = (page) => page.locator("[data-quick-start]");
const options = (page) => quick(page).locator("[data-register-option]").evaluateAll((all) => all.map((item) => item.dataset.registerOption));
/** Espera a que la pantalla ya corrió sus efectos: la ventana ya salió o ya no va a salir. */
const settled = (page) => page.waitForFunction(() => sessionStorage.getItem("crm.quick-start") === "1").then(() => page.waitForTimeout(400));
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(700); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };

try {
  const owner = await account(PHONE);
  const email = `accesos-${run}@e2e.test`;
  await owner.api("/api/auth/sign-up/email", "POST", { email, password, name: "Axel Accesos" });
  await owner.context.request.post("/api/auth/organization", { headers: { origin: BASE }, data: { name: `Accesos ${run}` } });

  console.log("== Celular, propietario ==");
  let page = await openAt(owner, "/");
  await quick(page).waitFor();
  check("al abrir salen las tres opciones", (await options(page)).join() === "inventario,prospecto,compartir", await options(page));
  await quick(page).evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
  const box = await quick(page).boundingBox();
  check("cabe completa en la pantalla", box.y >= 0 && box.y + box.height <= 844 && box.x >= 0 && box.x + box.width <= 390, box);
  await shot(page, "celular");
  await quick(page).getByRole("button", { name: "Ir al CRM" }).tap();
  await quick(page).waitFor({ state: "detached" });
  check("se cierra sin elegir y deja la pantalla de entrada", page.url().endsWith("/dashboard"), page.url());
  await page.reload();
  await settled(page);
  check("al recargar no vuelve a salir", await quick(page).count() === 0);
  await page.goto("/inicio");
  await settled(page);
  check("al cambiar de pantalla tampoco", await quick(page).count() === 0);

  page = await openAt(owner, "/");
  await quick(page).locator("[data-register-option=inventario]").tap();
  await page.getByRole("dialog", { name: /^Agregar (propiedad|producto)$/ }).waitFor();
  check("agregar a inventario abre la captura", new URL(page.url()).pathname === "/catalog" && await quick(page).count() === 0, page.url());
  check("la dirección queda limpia", !page.url().includes("abrir="), page.url());
  await page.reload();
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.waitForTimeout(800);
  check("al recargar la captura no se reabre", await page.getByRole("dialog").count() === 0);

  page = await openAt(owner, "/");
  await quick(page).locator("[data-register-option=prospecto]").tap();
  await page.getByRole("dialog", { name: /prospecto/i }).waitFor();
  check("agregar prospecto abre su alta", new URL(page.url()).pathname === "/prospectos", page.url());

  page = await openAt(owner, "/");
  await quick(page).locator("[data-register-option=compartir]").tap();
  await page.getByRole("dialog", { name: "Compartir inventario" }).waitFor();
  check("compartir inventario abre su ventana en el celular", new URL(page.url()).pathname === "/catalog", page.url());

  page = await openAt(owner, "/prospectos");
  await settled(page);
  check("un enlace directo no la muestra", await quick(page).count() === 0);
  await page.goto("/dashboard");
  await settled(page);
  check("ni después, en esa misma pestaña", await quick(page).count() === 0);

  console.log("== Computadora, asesor ==");
  await owner.api("/api/settings/team", "POST", { name: "Maria", email: `maria-${run}@e2e.test`, password, role: "member" });
  const member = await account(DESKTOP);
  const desk = await openAt(member, "/login");
  const login = async () => {
    await desk.getByLabel("Correo").fill(`maria-${run}@e2e.test`);
    await desk.getByLabel("Contraseña", { exact: true }).fill(password);
    await desk.getByRole("button", { name: "Entrar", exact: true }).click();
    await quick(desk).waitFor({ timeout: 60_000 });
  };
  await login();
  check("con la página apagada, un asesor no ve compartir", (await options(desk)).join() === "inventario,prospecto", await options(desk));
  await desk.keyboard.press("Escape");
  await quick(desk).waitFor({ state: "detached" });
  check("Escape la cierra", true);

  await owner.api("/api/catalog/landing", "PATCH", { enabled: true });
  await member.context.clearCookies();
  await desk.goto("/login");
  await login();
  check("al volver a iniciar sesión sale otra vez, ya con compartir", (await options(desk)).join() === "inventario,prospecto,compartir", await options(desk));
  await shot(desk, "computadora");
  await desk.mouse.click(20, 450);
  await quick(desk).waitFor({ state: "detached" });
  check("tocar fuera la cierra", true);

  await owner.api("/api/settings/modules", "PATCH", { hidden: [], labels: {}, hideSectionLabels: false, roleVisibility: { "/prospectos": "admin" } });
  const other = await openAt(member, "/");
  await quick(other).waitFor();
  check("no ofrece un módulo que su cuenta no ve", (await options(other)).join() === "inventario,compartir", await options(other));
  check("sin errores en la pantalla", errors.length === 0, errors);
} catch (error) {
  check(String(error?.stack ?? error), false);
} finally {
  await browser.close();
}
console.log(failures ? `${failures} fallas` : "Todo bien");
process.exit(failures ? 1 : 0);

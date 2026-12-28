/**
 * E2E del botón único «Registrar»: Balance, Registros comerciales y Hojas de cálculo.
 *
 * Uso: APP_BASE_URL=http://localhost:3101 node scripts/e2e-registrar.mjs
 * Requiere la app local con ALLOW_SIGNUP=true. SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(BASE).hostname)) throw new Error("e2e-registrar solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", ...iphone });
  context.setDefaultTimeout(20_000);
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
    return res.json();
  };
  await call("/api/auth/sign-up/email", "POST", { email: `registrar-${run}@e2e.test`, password: "password-e2e-123", name: "Dueño Registrar" });
  await context.request.post(`${BASE}/api/auth/organization`, { headers: { origin: BASE }, data: { name: `Registrar ${run}` } });

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = async (name) => { if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
  const steps = page.locator("[data-step-dialog]");
  const press = (name) => steps.getByRole("button", { name, exact: true }).tap();
  const register = async (kind) => {
    await page.locator("main header").getByRole("button", { name: "Registrar", exact: true }).tap();
    if (kind) await page.locator(`[data-register-option=${kind}]`).tap();
  };

  await page.goto("/balance");
  await register();
  check("ofrece las tres cosas", (await page.locator("[data-register-option]").count()) === 3);
  await shot("elegir");
  await page.locator("[data-register-option=cuenta]").tap();
  await press("Siguiente");
  check("dice qué falta en lugar de avanzar", (await steps.getByRole("alert").innerText()).includes("Escribe de qué es la cuenta"));
  await steps.getByRole("textbox", { name: "Concepto" }).fill("Enganche");
  await press("Siguiente");
  await steps.getByRole("textbox", { name: "Importe (MXN)" }).fill("1200.50");
  await press("Guardar cuenta");
  await steps.waitFor({ state: "detached" });
  const [charge] = (await call("/api/charges")).charges;
  check("la cuenta se guarda con centavos", charge?.concept === "Enganche" && charge.totalAmount === 120_050, charge);

  await register("pago");
  const account = steps.locator("select").first();
  await account.locator(`option[value="${charge.id}"]`).waitFor({ state: "attached" });
  await account.selectOption(charge.id);
  await press("Siguiente");
  const amount = await steps.locator("#payment-monto").inputValue();
  check("al elegir la cuenta, el monto llega lleno", amount.replace(",", "") === "1200.50", amount);
  await shot("pago");
  await press("Guardar");
  await steps.waitFor({ state: "detached" });
  check("el pago entra al balance", (await call("/api/finances/balance")).balance.ingresos === 120_050);

  await page.goto("/commercial");
  check("Registros comerciales pregunta qué registrar", (await page.locator("[data-register-option]").count()) === 3 && (await page.locator("main input").count()) === 0);
  await shot("comercial");
  await page.locator("[data-register-option=venta]").tap();
  await page.getByRole("heading", { name: "Registrar venta de Marketplace" }).waitFor();
  await page.getByRole("button", { name: "Registrar otra cosa" }).tap();
  await page.locator("[data-register-option=campana]").waitFor();

  await page.goto("/hojas");
  const importIcon = page.getByRole("button", { name: "Importar Excel o CSV" });
  const importFile = async (name) => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), importIcon.tap()]);
    await chooser.setFiles({ name, mimeType: "text/csv", buffer: Buffer.from("Canal,Total\nWeb,10\n") });
    await page.waitForURL(/\/hojas\/sht/);
  };
  await importFile("ventas.csv");
  check("sin hojas todavía, también se puede importar", true);
  await page.goto("/hojas");
  const search = page.getByLabel(/Buscar por nombre/);
  await search.waitFor();
  const [box, field] = [await importIcon.boundingBox(), await search.boundingBox()];
  check("importar va junto al buscador, solo con su icono", Math.abs(box.y - field.y) < 4 && box.x > field.x + field.width && box.width <= 48 && (await importIcon.innerText()) === "", { box, field });
  check("ya no hay botón de opciones", !(await page.locator("main [data-phone-toggle]:visible").count()));
  await shot("hojas");
  await search.fill("ventas");
  await page.getByText("1 resultado", { exact: true }).waitFor();
  check("el contador sale al buscar", true);
  await page.goto("/hojas");
  await importFile("gastos.csv");
  check("sin errores en la pantalla", errors.length === 0, errors);
} catch (error) {
  check(String(error?.stack ?? error), false);
} finally {
  await browser.close();
}
console.log(failures ? `${failures} fallas` : "Todo bien");
process.exit(failures ? 1 : 0);

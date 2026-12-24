/**
 * E2E del formato de números: lo que se escribe a mano se ve como 1,200,000.00
 * mientras se captura, y se guarda por el valor correcto.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true.
 * SHOTS=<carpeta> guarda capturas de la pantalla.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-formato-montos solo puede ejecutarse contra localhost");
}

let failures = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(actual)}, se esperaba ${JSON.stringify(expected)}`}`);
  if (!ok) failures += 1;
}

const run = Date.now().toString(36);
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL: BASE, locale: "es-MX", viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, extraHTTPHeaders: { origin: BASE } });
async function api(path, method = "GET", data) {
  const res = await context.request.fetch(path, { method, data });
  const json = await res.json().catch(() => null);
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${JSON.stringify(json)}`);
  return json;
}
await api("/api/auth/sign-up/email", "POST", { email: `montos-${run}@e2e.test`, password: "password-e2e-123", name: "Montos" });
await api("/api/auth/organization", "POST", { name: `Montos ${run}` });

const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const shot = (name) => process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined;
const caret = (field) => field.evaluate((node) => node.selectionStart);

// Expediente: el campo que reportó el negocio.
const expediente = await api("/api/expedientes", "POST", { titulo: "Casa Villa del Sol", title: "Casa Villa del Sol" });
const id = expediente.expediente?.id ?? expediente.id;
await page.goto(`/expedientes?id=${id}`);
const abrir = page.getByText("Casa Villa del Sol").first();
await abrir.waitFor();
const ganancia = page.getByLabel(/Cuánto se ganará/);
if (!(await ganancia.isVisible().catch(() => false))) await abrir.click();
await ganancia.waitFor();
await ganancia.click();
await page.keyboard.type("1200000");
check("pone las comas mientras se escribe", await ganancia.inputValue(), "1,200,000");
await page.keyboard.type(".5");
check("acepta centavos", await ganancia.inputValue(), "1,200,000.5");
await page.keyboard.type("x");
check("ignora letras", await ganancia.inputValue(), "1,200,000.5");
await ganancia.evaluate((node) => node.setSelectionRange(2, 2));
await page.keyboard.type("9");
check("se puede corregir a la mitad", [await ganancia.inputValue(), await caret(ganancia)], ["19,200,000.5", 2]);
await page.keyboard.press("Backspace");
check("borrar deja el cursor en su lugar", [await ganancia.inputValue(), await caret(ganancia)], ["1,200,000.5", 1]);
await page.keyboard.press("Delete");
check("«Suprimir» frente a la coma borra el dígito", await ganancia.inputValue(), "100,000.5");
await ganancia.fill("1200000");
await ganancia.blur();
check("completa los centavos al salir", await ganancia.inputValue(), "1,200,000.00");
await shot("expediente-ganancia");
await Promise.all([
  page.waitForResponse((res) => res.url().includes("/balance") && res.request().method() === "PATCH"),
  page.getByRole("button", { name: "Guardar ganancia" }).click(),
]);
check("guarda 1,200,000 pesos", (await api(`/api/expedientes/${id}/balance`)).gananciaCents, 120_000_000);
await page.reload();
if (!(await ganancia.isVisible({ timeout: 3000 }).catch(() => false))) await abrir.click();
await ganancia.waitFor();
await page.waitForFunction(() => document.querySelector("#expediente-ganancia")?.value);
check("al volver se ve con formato", await ganancia.inputValue(), "1,200,000.00");

// Contratos: importe en texto; una frase no se toca.
await page.goto("/contratos");
const monto = page.getByLabel(/^Monto total/);
await monto.click();
await page.keyboard.type("1500000");
check("contrato: monto con comas", await monto.inputValue(), "1,500,000");
await monto.fill("15% del total");
check("contrato: respeta un texto", await monto.inputValue(), "15% del total");

// Cotización: el formulario guarda números, no texto.
await page.goto("/quotes");
await page.getByRole("button", { name: /nueva cotizaci[oó]n/i }).first().click();
const precio = page.locator("label", { hasText: "Precio unitario" }).first().locator("xpath=following-sibling::input");
await precio.click();
await page.keyboard.type("12500.05");
check("cotización: escribe decimales con cero", await precio.inputValue(), "12,500.05");
await shot("cotizacion");

// Propiedad: precio y superficie.
await page.goto("/catalog");
await page.getByRole("button", { name: /agregar/i }).first().click();
const precioFicha = page.locator("#prod-precio");
await precioFicha.waitFor({ timeout: 10_000 });
await precioFicha.click();
await page.keyboard.type("1700000");
check("propiedad: precio con comas", await precioFicha.inputValue(), "1,700,000");
await shot("propiedad");

check("sin errores en la página", errors, []);
await browser.close();
console.log(failures ? `\n${failures} fallo(s)` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

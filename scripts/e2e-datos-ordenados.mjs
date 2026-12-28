/**
 * E2E de los datos de un registro: cada uno con su etiqueta, en la misma
 * columna en todas las filas y sin desbordar el teléfono.
 *
 * Uso: APP_BASE_URL=http://localhost:3000 node scripts/e2e-datos-ordenados.mjs
 * Requiere ALLOW_SIGNUP=true, FUNCIONES_NUEVAS=todas y DATABASE_URL local. SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-datos-ordenados solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const sql = postgres(DB, { max: 1, onnotice: () => undefined });
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
  const context = await browser.newContext({ ...iphone, serviceWorkers: "block", baseURL: BASE, locale: "es-MX" });
  context.setDefaultTimeout(30_000);
  const must = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
    return res.json().catch(() => null);
  };
  await must("/api/auth/sign-up/email", "POST", { email: `datos-${run}@e2e.test`, password: "password-e2e-123", name: "Axel Prueba" });
  await must("/api/auth/organization", "POST", { name: `Datos ${run}` });
  const [{ organization_id: org }] = await sql`select organization_id from member m join "user" u on u.id = m.user_id where u.email = ${`datos-${run}@e2e.test`}`;

  // La receta de la captura, con nombres cortos y largos.
  const recipe = [["Huevo", "pz", 2, 1, 400], ["Mantequilla", "kg", 0.0125, 0, 26600], ["Harina de trigo", "kg", 0.25, 0.05, 2600], ["Azúcar refinada", "kg", 0.065, 0.04, 4200], ["Polvo para hornear", "kg", 0.006, 0.17, 10000]];
  for (const [name, unit, , , unitPriceCents] of recipe) await must("/api/modulo-insumos", "POST", { name, unit, unitPriceCents, minimumQuantity: 2, openingQuantity: 10 });
  const { product } = await must("/api/catalog", "POST", { name: "Galleta Osito", tipo: "producto", price: 5000 });
  const { instructivo } = await must("/api/modulo-insumos/instructivos", "POST", { productId: product.id });
  const { insumos } = await must("/api/modulo-insumos");
  await must(`/api/modulo-insumos/instructivos/${instructivo.id}`, "PUT", {
    expectedVersion: instructivo.version, name: "Galleta Osito", instructionsText: "",
    lines: recipe.map(([name, , quantity, wastePercent]) => ({ materialId: insumos.find((item) => item.name === name).id, quantity, wastePercent })),
  });
  await must("/api/modulo-insumos/elaboraciones", "POST", { instructionId: instructivo.id, pieces: 2, idempotencyKey: `datos_${run}` });
  const { contact } = await must("/api/contacts", "POST", { name: "Ana María Fernández de la Garza", phone: "6641230001" });
  await must("/api/finances/receivables", "POST", { concept: "Enganche", contactId: contact.id, totalAmount: 120_000_000 });
  await must("/api/finances/receivables", "POST", { concept: "Anticipo de la remodelación completa del local", totalAmount: 450_000 });
  await sql`insert into expense (id, organization_id, descripcion, categoria, monto, metodo, proveedor) values
    (${`g1${run}`}, ${org}, 'Luz', 'servicios', 85000, 'efectivo', null), (${`g2${run}`}, ${org}, 'Lonas para la campaña de enero', 'marketing', 1250000, 'transferencia', 'Impresos y Lonas del Noroeste')`;
  await must("/api/projects", "POST", { name: "Sitio web", contactId: contact.id });

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = async (name, target = page) => { if (SHOTS) { await target.addStyleTag({ content: "nextjs-portal{display:none}" }); await target.waitForTimeout(500); await target.screenshot({ path: `${SHOTS}/${name}.png` }); } };
  const fits = (target = page) => target.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("[data-fields]")].every((el) => el.scrollWidth <= el.clientWidth + 1));
  /** Dónde empieza cada etiqueta, fila por fila: todas deben coincidir. */
  const starts = (rows) => rows.evaluateAll((items) => items.map((row) => [...row.querySelectorAll('[data-fields="columns"] > span')].map((field) => Math.round(field.getBoundingClientRect().left - row.getBoundingClientRect().left)).join()));
  const aligned = async (rows) => { const all = await starts(rows); return { ok: all.length > 1 && all[0] !== "" && new Set(all).size === 1, all }; };
  const openRecipe = async (target) => {
    await target.goto("/modulo-insumos");
    const button = target.getByRole("button", { name: "Ver", exact: true });
    for (let i = 0; i < 40 && !(await button.isVisible()); i++) { await target.getByRole("tab", { name: "Instructivos" }).click({ timeout: 2_000 }).catch(() => undefined); await target.waitForTimeout(250); }
  };

  console.log("== Receta ==");
  await openRecipe(page);
  check("los instructivos caben", await fits());
  await shot("instructivos");
  await page.getByRole("button", { name: "Ver", exact: true }).tap();
  const lines = page.locator("[data-instruction-lines] > div");
  await lines.first().waitFor();
  const text = (await lines.nth(1).innerText()).replace(/\s+/g, " ");
  check("cada dato lleva su etiqueta", text === "Mantequilla Cantidad 0.0125 kg Merma 0% Precio por kg $266.00", text);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const result = await aligned(lines);
    check(`a ${width} px todos los insumos usan las mismas columnas`, result.ok && (await fits()), result.all);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("receta");
  await page.getByRole("dialog").getByRole("button", { name: "Cerrar" }).last().tap();
  await page.getByRole("tab", { name: "Elaboración" }).tap();
  const history = page.locator("[data-elaboration-history]");
  await history.locator("article").first().waitFor();
  check("el historial separa piezas, costo y merma", /Piezas 2 Costo \$[\d.,]+ Merma \$/.test((await history.innerText()).replace(/\s+/g, " ")) && (await fits()), await history.innerText());
  await history.locator("article").first().scrollIntoViewIfNeeded();
  await shot("historial");

  console.log("== Balance ==");
  await page.goto("/balance");
  const debts = page.locator("div.rounded-lg", { has: page.locator('[data-fields="columns"]') }).filter({ hasText: "Pendiente" });
  await debts.first().waitFor();
  const accounts = await aligned(debts);
  check("las cuentas por cobrar usan las mismas columnas", accounts.ok && (await fits()), accounts.all);
  const movement = (await page.locator("[data-movements] > li").filter({ hasText: "Lonas" }).innerText()).replace(/\s+/g, " ");
  check("un gasto dice método, categoría y proveedor", /Método transferencia Categoría marketing Proveedor Impresos/.test(movement), movement);
  await shot("balance");
  await debts.first().scrollIntoViewIfNeeded();
  await shot("balance-cuentas");

  console.log("== Demás pantallas en el teléfono ==");
  for (const path of ["/projects", "/pipeline", "/dashboard", "/contratos", "/settings/activity", "/settings/sessions"]) {
    const res = await page.goto(path, { waitUntil: "domcontentloaded" });
    // Aquí los datos salen al desplegar, o todavía no hay registros.
    const listed = ["/pipeline", "/contratos", "/settings/activity"].includes(path) || await page.locator("[data-fields]:visible").first().waitFor().then(() => true, () => false);
    check(`${path} ordena sus datos y cabe en el teléfono`, res.status() < 400 && listed && (await fits()), { status: res.status(), listed });
    await shot(path.slice(1).replace("/", "-"));
  }

  console.log("== Computadora ==");
  const wide = await browser.newContext({ storageState: await context.storageState(), viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, serviceWorkers: "block", baseURL: BASE, locale: "es-MX" });
  const desk = await wide.newPage();
  await openRecipe(desk);
  await desk.getByRole("button", { name: "Ver", exact: true }).click();
  await desk.locator("[data-instruction-lines] > div").first().waitFor();
  const onDesk = await aligned(desk.locator("[data-instruction-lines] > div"));
  check("la receta también se alinea en la computadora", onDesk.ok, onDesk.all);
  await shot("receta-escritorio", desk);
  await desk.goto("/balance");
  await desk.getByText("Cuentas por cobrar").first().waitFor();
  await desk.getByText("Lonas para la campaña").first().scrollIntoViewIfNeeded();
  check("el balance cabe en la computadora", await fits(desk));
  await shot("balance-escritorio", desk);
  check("sin errores en pantalla", errors.length === 0, errors);
} catch (error) {
  check("la prueba terminó", false, String(error));
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

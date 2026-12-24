/**
 * E2E de Crédito y Deudas en un celular: capturar, pagar, editar y ver los
 * totales, con el camino infeliz (datos faltantes, pago de más, red caída).
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true. SHOTS=<carpeta> guarda capturas.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-credito-deudas solo puede ejecutarse contra localhost");
}

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const run = Date.now().toString(36);
const iso = (days) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Tijuana" }).format(new Date());
  return new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
};

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, baseURL: BASE, locale: "es-MX" });
context.setDefaultTimeout(15_000);
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
const api = async (path, method = "GET", data) => {
  const res = await context.request.fetch(path, { method, data, headers: { origin: BASE } });
  const json = await res.json().catch(() => null);
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${JSON.stringify(json)}`);
  return json;
};
const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const dialog = page.getByRole("dialog");
const tab = (name) => page.getByRole("tab", { name, exact: true }).click();
const summary = (part) => page.locator(`[data-cartera-${part}]`).innerText();
const status = (text) => page.getByRole("status").filter({ hasText: text }).waitFor();

try {
  await api("/api/auth/sign-up/email", "POST", { email: `credito-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" });
  await api("/api/auth/organization", "POST", { name: `Crédito ${run}` });
  await api("/api/contacts", "POST", { name: "Ana López", phone: "6641230001" });

  await page.goto("/balance");

  // ── Deudas ──
  await tab("Deudas");
  await page.getByText("No tienes deudas pendientes.").waitFor();
  const add = page.getByRole("button", { name: "Agregar deuda" });
  check("«Agregar deuda» se ve sin bajar la pantalla", ((await add.boundingBox())?.y ?? 9999) < 700, await add.boundingBox());
  await add.click();
  await dialog.getByRole("button", { name: "Guardar deuda" }).click();
  check("avisa qué falta", (await dialog.getByRole("alert").innerText()).includes("a quién le debes"));
  await dialog.getByLabel("¿A quién le debes?").fill("Banco Norte");
  await dialog.getByLabel("¿De qué es?").fill("Préstamo de equipo");
  await dialog.getByLabel("Cuánto debes").fill("8,500");
  await dialog.getByRole("button", { name: "En varios pagos" }).click();
  await dialog.getByLabel("Monto de cada pago").fill("850");
  await dialog.getByLabel("¿Cuándo es el próximo pago?").fill(iso(-3));
  check("explica el plan de pagos", (await page.locator("[data-deuda-plan]").innerText()).includes("10 pagos"));
  await shot("deuda-nueva");
  await page.route("**/api/debts", (route) => route.request().method() === "POST" ? route.abort() : route.continue());
  await dialog.getByRole("button", { name: "Guardar deuda" }).click();
  await dialog.getByRole("alert").filter({ hasText: "No hay conexión" }).waitFor();
  check("sin red no se pierde lo capturado", (await dialog.getByLabel("Cuánto debes").inputValue()) === "8,500.00");
  await page.unroute("**/api/debts");
  await dialog.getByRole("button", { name: "Guardar deuda" }).click();
  await status("Deuda guardada");

  await add.click();
  await dialog.getByLabel("¿A quién le debes?").fill("Imprenta Sol");
  await dialog.getByLabel("¿De qué es?").fill("Lonas");
  await dialog.getByLabel("Cuánto debes").fill("1200.50");
  await dialog.getByLabel("¿Cuándo tienes que pagar?").fill(iso(10));
  await dialog.getByRole("button", { name: "Guardar deuda" }).click();
  await page.getByText("Imprenta Sol").waitFor();

  let text = await summary("resumen");
  check("total de deudas", text.includes("$9,700.50"), text);
  check("la deuda atrasada se cuenta solo como vencida", (await summary("vencido")).includes("1 deuda") && (await summary("vencido")).includes("$850.00"), await summary("vencido"));
  check("la otra se cuenta solo como próxima", (await summary("proximo")).includes("1 deuda") && (await summary("proximo")).includes("$1,200.50"), await summary("proximo"));
  await shot("deudas");

  const bank = page.locator("[data-deuda-id]").filter({ hasText: "Banco Norte" });
  await bank.getByRole("button", { name: "Registrar pago" }).click();
  check("el pago llega con el abono escrito", (await dialog.getByLabel("Monto del pago").inputValue()) === "850.00");
  await shot("deuda-pago");
  await dialog.getByLabel("Monto del pago").fill("99999");
  await dialog.getByRole("button", { name: "Registrar pago" }).click();
  check("no deja pagar de más", (await dialog.getByRole("alert").innerText()).includes("$8,500.00"));
  await dialog.getByLabel("Monto del pago").fill("850");
  await dialog.getByRole("button", { name: "Registrar pago" }).click();
  await status("Pago registrado");
  await bank.getByText("Faltan $7,650.00").waitFor();
  check("al pagar deja de estar vencida", (await summary("vencido")).includes("0 deudas"), await summary("vencido"));

  await bank.getByRole("button", { name: "Editar" }).click();
  await dialog.getByLabel("¿De qué es?").fill("Préstamo de cómputo");
  await dialog.getByRole("button", { name: "Guardar cambios" }).click();
  await bank.getByText("Préstamo de cómputo").waitFor();
  const debts = (await api("/api/debts")).debts;
  const edited = debts.find((debt) => debt.creditor === "Banco Norte");
  check("editar no cambia montos ni pagos", edited.originalAmount === 850_000 && edited.remainingAmount === 765_000 && edited.paymentsMade === 1 && edited.paymentAmount === 85_000, edited);

  const print = page.locator("[data-deuda-id]").filter({ hasText: "Imprenta Sol" });
  await print.getByRole("button", { name: "Registrar pago" }).click();
  await dialog.getByRole("button", { name: "Registrar pago" }).click();
  await page.getByText("Ya pagadas o canceladas (1)").waitFor();
  check("la deuda liquidada sale de las pendientes", !(await print.isVisible()));

  const twice = { amount: 100, method: "Efectivo", requestId: `doble-${run}` };
  const statuses = await Promise.all([1, 2].map(() => context.request.post(`/api/debts/${edited.id}/payments`, { data: twice, headers: { origin: BASE } }).then((res) => res.status())));
  check("un doble toque registra un solo pago", statuses.sort().join() === "201,409", statuses);

  // ── Crédito ──
  await tab("Crédito");
  await page.getByText("Nadie te debe por ahora.").waitFor();
  await page.getByRole("button", { name: "Agregar cobro" }).click();
  await dialog.locator("select").first().selectOption({ label: "Ana López · 6641230001" }).catch(async () => {
    const value = await dialog.locator("select").first().locator("option", { hasText: "Ana López" }).getAttribute("value");
    await dialog.locator("select").first().selectOption(value);
  });
  await dialog.getByLabel("Pago mensual").fill("5000");
  await dialog.getByLabel("¿Cuántos meses?").fill("3");
  await dialog.getByLabel("¿Cuándo es el primer pago?").fill("2027-01-31");
  check("explica el crédito", (await page.locator("[data-credito-plan]").innerText()).includes("$15,000.00"));
  await shot("credito-nuevo");
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await status("Cobro guardado");
  let credit = await api("/api/rentas/contratos");
  const dates = credit.charges.map((charge) => charge.dueDate.slice(0, 10)).sort();
  check("el día 31 respeta los meses cortos", dates.join() === "2027-01-31,2027-02-28,2027-03-31", dates);

  await page.getByRole("button", { name: "Agregar cobro" }).click();
  await dialog.locator("select").first().selectOption(credit.contracts[0].contactId);
  await dialog.getByRole("button", { name: "Un solo pago" }).click();
  await dialog.getByLabel("¿De qué es?").fill("Comisión de venta");
  await dialog.getByLabel("Cuánto te debe").fill("2000");
  await dialog.getByLabel("¿Cuándo te tiene que pagar?").fill(iso(-2));
  await dialog.getByRole("button", { name: "Guardar" }).click();
  const loose = page.locator("[data-credito-id]").filter({ hasText: "Comisión de venta" });
  await loose.waitFor();
  check("un cobro sin crédito aparece en la lista", await loose.isVisible());
  text = await summary("resumen");
  check("total por cobrar", text.includes("$17,000.00"), text);
  await shot("credito");

  const monthly = page.locator("[data-credito-id]").filter({ hasText: "Pagos mensuales" });
  await monthly.getByRole("button", { name: "Registrar cobro" }).click();
  await dialog.getByLabel("Monto del pago").fill("1500");
  await dialog.getByRole("button", { name: "Registrar cobro" }).click();
  await status("Cobro registrado");
  credit = await api("/api/rentas/contratos");
  const paid = credit.charges.filter((charge) => charge.paidAmount > 0);
  check("cobra el pago más antiguo y acepta pagos parciales", paid.length === 1 && paid[0].dueDate.startsWith("2027-01-31") && paid[0].paidAmount === 150_000, paid);
  await monthly.getByText("Ver todos los pagos").click();
  await monthly.getByText("Faltan $3,500.00").waitFor();

  await tab("Resumen");
  await page.getByText("Crédito por cobrar").waitFor();
  text = await page.locator("[data-resumen-rentas-y-balance]").innerText();
  check("Resumen coincide con Crédito", text.includes("$15,500.00"), text);
  await tab("Balance");
  const balance = await api("/api/finances/balance");
  check("Balance refleja cobros y pagos", balance.balance.ingresos === 150_000 && balance.balance.egresos === 205_150, balance.balance);

  // ── Pantallas ──
  for (const [width, height] of [[320, 640], [390, 844], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    for (const name of ["Deudas", "Crédito"]) {
      await tab(name);
      await page.locator("[data-cartera-resumen]").waitFor();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      check(`${name} cabe en ${width}px`, overflow <= 0, overflow);
      if (width === 1280) await shot(`escritorio-${name === "Deudas" ? "deudas" : "credito"}`);
    }
  }
  check("sin errores en el navegador", pageErrors.length === 0, pageErrors);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} fallos` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

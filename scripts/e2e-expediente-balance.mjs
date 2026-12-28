/**
 * E2E del balance por expediente: captura desde la pantalla, gastos compartidos
 * con Contabilidad, permisos del asesor y aislamiento entre negocios.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true.
 * SHOTS=<carpeta> guarda capturas de la pantalla.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-expediente-balance solo puede ejecutarse contra localhost");
}

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}

const PASSWORD = "password-e2e-123";
const run = Date.now().toString(36);
const emailOf = (name) => `${name}-${run}@e2e.test`;

function session() {
  const jar = new Map();
  const call = async (path, method = "GET", data) => {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        origin: BASE,
        "content-type": "application/json",
        cookie: [...jar].map(([key, value]) => `${key}=${value}`).join("; "),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    for (const item of res.headers.getSetCookie()) {
      const [pair] = item.split(";");
      jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  call.jar = jar;
  return call;
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};
async function negocio(name) {
  const call = session();
  must("alta", await call("/api/auth/sign-up/email", "POST", { email: emailOf(name), password: PASSWORD, name }));
  must("negocio", await call("/api/auth/organization", "POST", { name: `${name} ${run}` }));
  return call;
}

const owner = await negocio("duena");
const otro = await negocio("vecino");
must("asesora", await owner("/api/settings/team", "POST", { name: "Maria", email: emailOf("maria"), password: PASSWORD, role: "member" }));
const maria = session();
must("sesión asesora", await maria("/api/auth/sign-in/email", "POST", { email: emailOf("maria"), password: PASSWORD }));
const mariaId = must("miembros", await owner("/api/members")).members.find((member) => member.email === emailOf("maria")).userId;

const TITLE = `Casa Las Palmas ${run}`;
const id = must("expediente", await owner("/api/expedientes", "POST", { title: TITLE, assignedUserId: mariaId })).id;
const url = `/api/expedientes/${id}/balance`;
const gasto = (descripcion, monto, extra = {}) => ({ descripcion, monto, categoria: "Servicios", metodo: "Transferencia", ...extra });
const previo = must("gasto previo", await owner("/api/expenses", "POST", gasto("Avalúo", 450_000))).expenseId;
const general = must("gasto general", await owner("/api/expenses", "POST", gasto("Renta de oficina", 1_000_000))).expenseId;

// ── Pantalla ──
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });
const cookies = (call) => [...call.jar].map(([name, value]) => ({ name, value, url: BASE }));
await context.addCookies(cookies(owner));
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const abrir = async (target) => {
  await target.goto(`${BASE}/expedientes`);
  await target.getByRole("button", { name: new RegExp(TITLE) }).first().click();
};
await abrir(page);
const card = page.locator("section[data-expediente-balance]");
const utilidad = card.locator("[data-expediente-utilidad]");
await card.waitFor({ timeout: 60_000 });
check("sin ganancia no se muestra una pérdida", (await utilidad.innerText()).includes("Captura cuánto se ganará"), await utilidad.innerText());

await card.getByLabel(/Cuánto se ganará/).fill("85,000.50");
await card.getByRole("button", { name: "Guardar ganancia" }).click();
await utilidad.getByText("$85,000.50").waitFor();
check("la ganancia se captura con comas y centavos", true);

await card.getByRole("button", { name: "Agregar gasto" }).click();
await page.locator("[data-register-option=existente]").click();
await card.getByLabel("Gasto de Contabilidad").selectOption(previo);
await card.getByRole("button", { name: "Sumar al expediente" }).click();
await utilidad.getByText("$80,500.50").waitFor();
check("un gasto ya capturado en Contabilidad se resta sin volver a escribirlo", true);

await card.getByRole("button", { name: "Agregar gasto" }).click();
await page.locator("[data-register-option=nuevo]").click();
const dialog = page.getByRole("dialog", { name: "Agregar gasto" });
check("el gasto nuevo queda fijado a este expediente", await dialog.getByLabel("Expediente").inputValue() === id && await dialog.getByLabel("Expediente").isDisabled());
await dialog.getByLabel("Descripción").fill("Publicidad del inmueble");
await dialog.getByRole("button", { name: "Siguiente" }).click();
await dialog.getByLabel("Monto (MXN)").fill("1500.25");
await dialog.getByRole("button", { name: "Guardar" }).click();
await utilidad.getByText("$79,000.25").waitFor();
check("la utilidad resta el gasto nuevo", true);

await card.getByRole("button", { name: "Cerrar negociación" }).click();
await card.getByText("Utilidad final").waitFor();
await page.getByText("Utilidad $79,000.25").waitFor();
check("al cerrar muestra la utilidad final, también en el listado", true);
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/expediente-balance.png` });

// ── Contabilidad ──
let res = must("contabilidad", await owner("/api/finances/balance"));
check("los egresos cuentan cada gasto una sola vez", res.balance.egresos === 450_000 + 1_000_000 + 150_025, res.balance);
check("Contabilidad dice de qué expediente es cada gasto",
  res.gastosRecientes.find((row) => row.id === previo)?.expedienteTitle === TITLE && res.gastosRecientes.find((row) => row.id === general)?.expedienteTitle === null, res.gastosRecientes);
const ganado = res.balance.ingresos;
check("al cerrar, la ganancia entra como ingreso una sola vez", ganado > 0, res.balance);
must("reabrir", await owner(url, "PATCH", { status: "abierto" }));
check("al reabrir se retira", must("contabilidad", await owner("/api/finances/balance")).balance.ingresos === 0);
must("cerrar", await owner(url, "PATCH", { status: "cerrado" }));
must("cerrar otra vez", await owner(url, "PATCH", { status: "cerrado" }));
check("cerrar dos veces no duplica el ingreso", must("contabilidad", await owner("/api/finances/balance")).balance.ingresos === ganado);

// ── Reglas ──
const segundo = must("segundo", await owner("/api/expedientes", "POST", { title: `Terreno ${run}` })).id;
res = await owner(`/api/expedientes/${segundo}/balance/gastos`, "POST", { expenseId: previo });
check("un gasto no se cuenta en dos expedientes", res.status === 409, res);
res = await owner(url, "PATCH", { gananciaCents: -1 });
check("rechaza una ganancia negativa", res.status === 422, res);
res = await owner(`/api/expedientes/${segundo}/balance`, "PATCH", { status: "cerrado" });
check("sin ganancia no se cierra y dice por qué", res.status === 422, res);
await owner(`/api/expedientes/${segundo}/balance`, "PATCH", { gananciaCents: 9_000_000_000 });
res = await owner(`/api/expedientes/${segundo}/balance`);
check("acepta una ganancia de 90 millones", res.json.utilidadCents === 9_000_000_000, res);

// ── Permisos y aislamiento ──
for (const [name, path, method, data] of [
  ["leer el balance", url, "GET"],
  ["cambiar la ganancia", url, "PATCH", { gananciaCents: 1 }],
  ["ver gastos disponibles", `${url}/gastos`, "GET"],
  ["ligar un gasto", `${url}/gastos`, "POST", { expenseId: general }],
]) {
  res = await maria(path, method, data);
  check(`la asesora no puede ${name}`, res.status === 403, res);
}
res = await maria("/api/expedientes");
const suyo = res.json.dossiers.find((row) => row.id === id);
check("la asesora ve su expediente sin ganancia ni utilidad", suyo && !("expectedGainCents" in suyo) && !("utilidadCents" in suyo) && res.json.canSeeBalance === false, res);
res = await maria(`/api/expedientes/${id}`, "DELETE");
check("la asesora no borra un expediente con balance", res.status === 409, res);
check("otro negocio no lee el balance", (await otro(url)).status === 404);
check("otro negocio no cambia la ganancia", (await otro(url, "PATCH", { gananciaCents: 1 })).status === 404);
check("otro negocio no liga gastos", (await otro(`${url}/gastos`, "POST", { expenseId: general })).status === 404);
res = await otro("/api/expenses", "POST", gasto("Intruso", 100, { expedienteId: id }));
check("otro negocio no registra gastos en este expediente", res.status === 422, res);

const contextMaria = await browser.newContext({ viewport: { width: 390, height: 844 } });
await contextMaria.addCookies(cookies(maria));
const pageMaria = await contextMaria.newPage();
await abrir(pageMaria);
await pageMaria.getByText("Subir PDF", { exact: true }).waitFor({ timeout: 60_000 });
check("la asesora no ve la calculadora", await pageMaria.locator("[data-expediente-balance]").count() === 0);

// ── Celular ──
await page.setViewportSize({ width: 390, height: 844 });
await abrir(page);
await card.waitFor();
await card.scrollIntoViewIfNeeded();
const overflow = await card.evaluate((node) => node.scrollWidth > node.clientWidth + 1 || node.getBoundingClientRect().right > window.innerWidth);
check("la calculadora cabe en el celular", !overflow);
if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/expediente-balance-celular.png` });

// ── Quitar y borrar ──
await card.getByRole("button", { name: "Quitar Avalúo de este expediente" }).click();
await utilidad.getByText("$83,500.25").waitFor();
check("quitar un gasto recalcula la utilidad", true);
must("borrar", await owner(`/api/expedientes/${id}`, "DELETE"));
res = must("contabilidad", await owner("/api/finances/balance"));
check("borrar el expediente conserva los gastos en Contabilidad", res.gastosRecientes.length === 3 && res.balance.egresos === 1_600_025, res.balance);
check("sin errores en la pantalla", errors.length === 0, errors);

await browser.close();
console.log(failures ? `\n${failures} comprobaciones fallaron` : "\nBalance por expediente: todo correcto");
process.exit(failures ? 1 : 0);

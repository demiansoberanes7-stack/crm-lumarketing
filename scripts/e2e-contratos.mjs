/**
 * E2E de Contratos: los datos capturados en «Editar cliente» llenan el contrato
 * al seleccionar al cliente, sin mezclar clientes, y salen en el PDF.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true; necesita `pdftotext`.
 * SHOTS=<carpeta> guarda capturas.
 */
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-contratos solo puede ejecutarse contra localhost");
}
let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const run = Date.now().toString(36);
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, baseURL: BASE, locale: "es-MX" });
context.setDefaultTimeout(20_000);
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

const PERSONALES = {
  "RFC": "LOAA800101AB1", "Fecha de nacimiento": "1980-01-01", "Domicilio": "Calle Roble 12, Centro, 22000, Tijuana",
  "Lugar de nacimiento": "Tijuana, Baja California", "Ocupación": "Contadora", "Representante legal (opcional)": "Rosa Díaz",
};
const OPERACION = {
  "Empresa titular del crédito": "INFONAVIT", "Inmueble en garantía": "Casa en Villa del Sol 1",
  "Monto total": "1,500,000.00", "Enganche": "150,000.00", "Fecha límite de pago": "2027-03-01", "Vigencia hasta": "2027-06-01",
  "Ciudad de firma y jurisdicción": "Tijuana", "Estado de jurisdicción": "Baja California", "Fecha de firma": "2027-01-10",
  "Testigo 1": "Marta Ruiz", "Testigo 2": "Luis Gil", "Cláusulas adicionales (opcional)": "Se entrega con llaves.",
};

try {
  await api("/api/auth/sign-up/email", "POST", { email: `contratos-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" });
  await api("/api/auth/organization", "POST", { name: `Contratos ${run}` });
  const ana = (await api("/api/contacts", "POST", { name: "Ana López", phone: "526641230001", isCustomer: true, medium: "llamada" })).contact;
  const beto = (await api("/api/contacts", "POST", { name: "Beto Mora", phone: "526641230002", isCustomer: true, medium: "llamada" })).contact;

  // ── Editar cliente ──
  // Desde la ficha: cada dato se toca, se escribe y se guarda solo.
  await page.goto("/contacts");
  await page.getByText("Ana López").first().click();
  await page.locator("[data-contact-contract] summary").click();
  const missing = page.locator("[data-contract-missing]");
  check("dice qué falta para el contrato", (await missing.innerText()).includes("RFC del comprador"), await missing.innerText());
  const field = (label) => page.locator(`[data-contact-contract] [data-inline-field^="${label}"]`).first();
  const patched = () => page.waitForResponse((r) => r.url().includes(`/api/contacts/${ana.id}`) && r.request().method() === "PATCH");
  for (const [label, value] of Object.entries({ ...PERSONALES, ...OPERACION })) {
    await field(label).getByRole("button").click();
    const response = patched();
    await field(label).locator("input, textarea").fill(value);
    await field(label).locator("input, textarea").blur();
    check(`guarda ${label}`, (await response).ok(), (await response).status());
    await field(label).getByRole("button").waitFor();
  }
  for (const [label, value] of [["Estado civil", "Casada"], ["Moneda", "MXN"]]) {
    const response = patched();
    await field(label).locator("select").selectOption(value);
    await response;
    await page.waitForFunction((name) => !document.querySelector(`[data-contact-contract] [data-inline-field^="${name}"] select`).disabled, label);
  }
  check("el saldo se calcula solo", (await field("Saldo").innerText()).includes("1,350,000.00"), await field("Saldo").innerText());
  check("avisa que el contrato saldrá completo", await missing.filter({ hasText: "se llenará completo" }).waitFor().then(() => true, () => false), await missing.innerText());
  await missing.scrollIntoViewIfNeeded();
  await shot("editar-cliente");
  const stored = (await api(`/api/contacts/${ana.id}`)).contact;
  check("los datos quedan guardados", stored.contractData.SALDO === "1,350,000.00" && stored.contractData.TESTIGO_DOS === "Luis Gil" && stored.rfc === "LOAA800101AB1" && !stored.isDraft, stored);
  const bad = await context.request.fetch(`/api/contacts/${ana.id}`, { method: "PATCH", data: { contractData: { OTRA: "x" } }, headers: { origin: BASE } });
  check("rechaza datos que no son del contrato", bad.status() >= 400 && bad.status() < 500, bad.status());

  // ── Contratos ──
  await page.goto("/contratos");
  const preview = page.locator("pre");
  const pick = async (name) => {
    await page.getByRole("combobox", { name: "Cliente", exact: true }).click();
    await page.getByRole("option", { name: new RegExp(name) }).click();
  };
  await pick("Ana López");
  await page.getByText("Datos de Ana López cargados").waitFor();
  const text = await preview.innerText();
  const expected = ["Ana López", "LOAA800101AB1", "Calle Roble 12", "Rosa Díaz", "1 de enero de 1980", "Contadora", "Casada", "INFONAVIT", "Villa del Sol 1",
    "MXN 1,500,000.00", "MXN 150,000.00", "MXN 1,350,000.00", "1 de marzo de 2027", "1 de junio de 2027", "10 de enero de 2027", "Baja California", "Marta Ruiz", "Luis Gil", "Se entrega con llaves."];
  check("seleccionar al cliente llena todo el contrato", expected.every((item) => text.includes(item)), expected.filter((item) => !text.includes(item)));
  const pending = await page.getByRole("status").filter({ hasText: /Faltan|completos/ }).innerText();
  check("solo queda pendiente lo del negocio", !/comprador|Monto|Testigo|Fecha|Moneda|Ciudad/.test(pending), pending);
  await shot("contrato-lleno");

  await page.getByRole("button", { name: "Guardar contrato" }).click();
  await page.getByText("Contrato guardado en el historial.").waitFor();

  await pick("Beto Mora");
  await page.getByText("Datos de Beto Mora cargados").waitFor();
  const other = await preview.innerText();
  check("al cambiar de cliente no queda nada del anterior", other.includes("Beto Mora") && !expected.some((item) => other.includes(item)), expected.filter((item) => other.includes(item)));

  // Editado en otra pestaña con Contratos abierto: se leen los datos al momento.
  await api(`/api/contacts/${beto.id}`, "PATCH", { contractData: { INMUEBLE: "Departamento Playas" } });
  await pick("Beto Mora");
  await preview.filter({ hasText: "Departamento Playas" }).waitFor();
  check("usa los datos más recientes del cliente", true);

  await page.route(`**/api/contacts/${ana.id}`, (route) => route.abort());
  await pick("Ana López");
  await page.getByRole("alert").filter({ hasText: "No se pudieron cargar" }).waitFor();
  check("sin conexión avisa y no cambia el contrato", (await preview.innerText()).includes("Beto Mora"));
  await page.unroute(`**/api/contacts/${ana.id}`);

  await page.getByRole("button", { name: "Cargar", exact: true }).click();
  await preview.filter({ hasText: "Ana López" }).waitFor();
  const loaded = await preview.innerText();
  check("abrir un contrato guardado no mezcla datos", !loaded.includes("Departamento Playas") && loaded.includes("Villa del Sol 1"));
  const download = page.waitForRequest((r) => r.url().endsWith("/api/contratos/pdf"));
  await page.getByRole("button", { name: "Descargar PDF" }).click();
  await page.getByRole("button", { name: "Generar PDF" }).click();
  const request = await download;
  const body = request.postDataJSON();
  check("el PDF queda ligado al cliente del contrato", body.contactId === ana.id, body.contactId);
  const pdf = await context.request.fetch("/api/contratos/pdf", { method: "POST", data: body, headers: { origin: BASE } });
  const pdfText = execFileSync("pdftotext", ["-layout", "-", "-"], { input: await pdf.body(), encoding: "utf8" }).replace(/\s+/g, " ");
  const absent = expected.filter((item) => !pdfText.includes(item));
  check("el PDF trae los datos del cliente", pdf.ok() && absent.length === 0, absent);
  check("sin errores en pantalla", pageErrors.length === 0, pageErrors);
} catch (error) {
  await shot("fallo");
  check("el recorrido termina", false, String(error));
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} fallos` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

/**
 * El campo «¿con quién?» de punta a punta: despliega nombres al escribir, da de
 * alta cliente, prospecto o proveedor sin salir y guarda el vínculo en cada
 * módulo. Guion: tests/e2e/us-buscador-contactos.md
 *
 * Requiere la app local con una BD de pruebas VACÍA, AGENDA=on y
 * ALLOW_SIGNUP=true. SCREENSHOT_DIR guarda capturas.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-buscador-contactos solo puede ejecutarse contra localhost");
}
const PASSWORD = "password-e2e-123";
const SHOTS = process.env.SCREENSHOT_DIR;
let failures = 0;
function check(name, ok, details) {
  if (!ok) failures++;
  console.log(`${ok ? "  OK  " : "  FAIL"} ${name}${ok || details === undefined ? "" : ` — ${JSON.stringify(details)?.slice(0, 600)}`}`);
}
const must = (name, response) => {
  if (response.status >= 300) throw new Error(`${name}: ${JSON.stringify(response)}`);
  return response.json;
};

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}
);
async function user(email, signUp) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  context.setDefaultTimeout(15_000);
  const call = async (path, method = "GET", data) => {
    const response = await context.request.fetch(`${BASE}${path}`, { method, data, headers: { origin: BASE } });
    return { status: response.status(), json: await response.json().catch(() => null) };
  };
  must(`sesión de ${email}`, await call(`/api/auth/${signUp ? "sign-up" : "sign-in"}/email`, "POST", {
    email, password: PASSWORD, ...(signUp ? { name: email.split("@")[0] } : {}),
  }));
  return { context, call };
}
/** La lista se rehace al terminar de escribir: se espera a que quede en `n`. */
async function settles(options, n) {
  for (let i = 0; i < 40; i++) {
    if ((await options.count()) === n) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}
/** El único buscador abierto dentro de `scope`, y sus piezas. */
const picker = (scope, label) => {
  const input = scope.getByRole("combobox", { name: label, exact: true });
  return {
    input,
    option: (name) => scope.getByRole("option", { name }),
    add: scope.locator("[data-contact-add]"),
    form: scope.locator("[data-quick-contact]"),
  };
};
async function quickAdd(scope, field, { typed, kind, phone }) {
  await field.input.fill(typed);
  await field.add.click();
  await field.form.getByRole("button", { name: kind, exact: true }).click();
  if (phone) await field.form.locator('input[type="tel"]').fill(phone);
  await field.form.getByRole("button", { name: `Guardar ${kind.toLowerCase()}` }).click();
  await field.form.waitFor({ state: "detached" });
}
const shot = (page, name) => SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : undefined;

try {
  const owner = await user("e2e@zorro.test", true);
  const newContact = async (name, phone, extra = {}) =>
    must(name, await owner.call("/api/contacts", "POST", { name, phone, isCustomer: false, ...extra })).contact;
  const ana = await newContact("Ana María Pérez", "5216641110001");
  await newContact("Anabel Torres", "5216641110002", { isCustomer: true });
  await newContact("Beto Núñez", "5216641110003", { notes: "Amigo de Ana" });
  const pinturas = must("proveedor", await owner.call("/api/suppliers", "POST", { name: "Pinturas Anáhuac", phone: "6641119999" })).supplier;
  must("propiedad", await owner.call("/api/catalog", "POST", { name: "Casa Playas", price: 250000000, currency: "MXN", tipo: "inmueble" }));

  const page = await owner.context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  console.log("Agregar venta en el Pipeline");
  await page.goto(`${BASE}/pipeline`);
  await page.getByRole("button", { name: "Agregar cliente" }).click();
  let dialog = page.getByRole("dialog", { name: /^Agregar/ });
  let field = picker(dialog, "Contacto asociado");
  await field.input.pressSequentially("ana", { delay: 20 });
  await field.option(/Anabel Torres/).waitFor();
  const names = await dialog.locator("[data-contact-picker] [role=option]").allInnerTexts();
  check("al escribir se despliegan solo los nombres relacionados", names.length === 2 && names.every((n) => /Ana/.test(n)), names);
  check("cada nombre dice si es cliente o prospecto", names.some((n) => n.includes("Cliente")) && names.some((n) => n.includes("Prospecto")), names);
  await shot(page, "venta-lista");
  await field.input.fill("perez ana");
  await field.option(/Ana María Pérez/).waitFor();
  check("encuentra sin acentos y en cualquier orden", await settles(dialog.locator("[data-contact-picker] [role=option]"), 1));
  await field.input.fill("664 111 0003");
  await field.option(/Beto/).waitFor();
  check("también busca por teléfono", await settles(dialog.locator("[data-contact-picker] [role=option]"), 1));
  await page.keyboard.press("Escape");
  check("Escape cierra la lista, no la ventana", await dialog.isVisible() && (await dialog.getByRole("listbox").count()) === 0);
  check("avisa si escribiste sin elegir", await dialog.getByText("Aún no eliges a nadie").isVisible());

  await field.input.fill("Vera Venta");
  await dialog.getByText("Nadie se llama «Vera Venta»").waitFor();
  await field.add.click();
  check("una venta no ofrece proveedor", (await field.form.getByRole("button", { name: "Proveedor", exact: true }).count()) === 0);
  await field.form.getByRole("button", { name: "Guardar prospecto" }).click();
  check("sin teléfono explica qué falta", await field.form.getByRole("alert").innerText().then((t) => t.includes("código de país")));
  await field.form.locator('input[type="tel"]').fill("52 1 664 111 0001");
  await field.form.getByRole("button", { name: "Guardar prospecto" }).click();
  await field.form.getByRole("button", { name: "Usar a Ana María Pérez" }).waitFor();
  check("un teléfono repetido ofrece a quien ya existe", true);
  await page.route("**/api/contacts", (route) => route.abort());
  await field.form.locator('input[type="tel"]').fill("52 1 664 111 0010");
  await page.keyboard.press("Enter");
  await field.form.getByRole("alert").filter({ hasText: "No hay conexión" }).waitFor();
  check("sin conexión conserva lo escrito", (await field.form.locator('input[type="tel"]').inputValue()).includes("0010"));
  await page.unroute("**/api/contacts");
  await shot(page, "venta-alta");
  await page.keyboard.press("Enter");
  await field.form.waitFor({ state: "detached" });
  check("queda elegida y la venta sigue abierta", (await field.input.inputValue()) === "Vera Venta" && await dialog.isVisible());
  await dialog.getByRole("button", { name: /^Agregar/ }).click();
  await dialog.waitFor({ state: "detached" });
  const vera = must("Vera", await owner.call("/api/contacts?by=name&q=vera%20venta")).contacts[0];
  const boards = await Promise.all(["prospectos", "clientes"].map(async (p) => JSON.stringify(must(p, await owner.call(`/api/pipeline/board?pipeline=${p}`))).split(`"id":"${vera.id}"`).length - 1));
  check("se crea una sola oportunidad", boards[0] + boards[1] === 1, boards);

  console.log("Crédito");
  await page.goto(`${BASE}/balance`);
  await page.getByRole("tab", { name: "Crédito" }).or(page.getByRole("button", { name: "Crédito", exact: true })).first().click();
  await page.getByRole("button", { name: "Agregar cobro" }).first().click();
  dialog = page.getByRole("dialog", { name: "Agregar cobro" });
  field = picker(dialog, "¿Quién te debe?");
  await field.input.fill("ana");
  await field.option(/Pinturas Anáhuac/).waitFor();
  check("en Créditos salen clientes, prospectos y proveedores", await settles(dialog.locator("[data-contact-picker] [role=option]"), 3), await dialog.locator("[data-contact-picker] [role=option]").allInnerTexts());
  await shot(page, "credito-lista");
  await field.option(/Pinturas Anáhuac/).click();
  await dialog.getByRole("textbox", { name: "Pago mensual" }).fill("1500");
  await dialog.locator('input[type="date"]').first().fill("2027-01-15");
  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  const credit = must("créditos", await owner.call("/api/rentas/contratos"));
  check("el crédito queda ligado al proveedor", credit.contracts[0]?.supplierId === pinturas.id && credit.contracts[0]?.contactName === "Pinturas Anáhuac" && credit.charges.every((c) => c.supplierId === pinturas.id), credit.contracts[0]);
  await page.getByText("Pinturas Anáhuac").first().waitFor();

  console.log("Balance: pago, cuenta por cobrar y gasto");
  await page.goto(`${BASE}/balance`);
  const panel = page.locator(".sheet-overlay");
  const next = () => panel.getByRole("button", { name: "Siguiente", exact: true }).click();
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await panel.locator("[data-register-option=pago]").click();
  field = picker(panel, "¿Quién paga? (opcional)");
  await quickAdd(panel, field, { typed: "Clara Cliente", kind: "Cliente", phone: "52 1 664 111 0020" });
  await next();
  await panel.locator("#payment-monto").fill("900");
  await panel.getByRole("button", { name: "Guardar", exact: true }).click();
  await panel.waitFor({ state: "detached" });
  await page.getByText("Clara Cliente").first().waitFor();
  check("el pago muestra quién pagó", true);
  await page.getByRole("button", { name: "Registrar", exact: true }).click();
  await panel.locator("[data-register-option=gasto]").click();
  await panel.locator("#expense-descripcion").fill("Recibo de luz");
  await next();
  await panel.getByText("Más opciones").click();
  field = picker(panel, "Proveedor");
  await quickAdd(panel, field, { typed: "Luz del Norte", kind: "Proveedor" });
  check("el gasto toma el nombre del proveedor nuevo", (await field.input.inputValue()) === "Luz del Norte");
  await panel.locator("#expense-monto").fill("300");
  await panel.getByRole("button", { name: "Guardar", exact: true }).click();
  await panel.waitFor({ state: "detached" });
  await page.getByText(/Luz del Norte/).first().waitFor();
  const receivable = await owner.call("/api/finances/receivables", "POST", { concept: "Devolución", totalAmount: 1000, supplierId: pinturas.id });
  check("una cuenta por cobrar acepta proveedor", receivable.status === 201, receivable);

  console.log("Tareas y proyectos");
  await page.goto(`${BASE}/tareas`);
  await page.getByRole("button", { name: "Agregar tarea" }).click();
  dialog = page.getByRole("form", { name: "Agregar tarea" });
  await dialog.getByLabel("Título").fill("Pedir muestras");
  field = picker(dialog, "Contacto (opcional)");
  await field.input.fill("pinturas");
  await field.option(/Pinturas/).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  check("con flechas y Enter se elige sin mandar el formulario", (await field.input.inputValue()) === "Pinturas Anáhuac" && await dialog.isVisible());
  await dialog.getByRole("button", { name: "Guardar tarea" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: /Pedir muestras/ }).click();
  await page.getByText("Pinturas Anáhuac").first().waitFor();
  await page.getByRole("button", { name: "Editar contacto" }).click();
  field = picker(page, "Elige con quién es");
  await field.input.fill("beto");
  await field.option(/Beto/).click();
  await page.getByRole("form", { name: "Editar contacto" }).getByRole("button", { name: "Guardar", exact: true }).click();
  await page.getByText("Beto Núñez").first().waitFor();
  const task = must("tareas", await owner.call("/api/tareas")).tasks[0];
  check("cambiar a un contacto suelta al proveedor", task.contactName === "Beto Núñez" && task.supplierId === null, task);
  const project = must("proyecto", await owner.call("/api/projects", "POST", { name: "Pintar oficina", supplierId: pinturas.id })).projectId;
  await page.goto(`${BASE}/projects?projectId=${project}`);
  await page.getByText("Proveedor: Pinturas Anáhuac").waitFor({ timeout: 60_000 });
  check("el proyecto muestra a su proveedor", true);
  await page.goto(`${BASE}/projects`);
  await page.getByRole("button", { name: "Agregar proyecto" }).first().click();
  await page.getByRole("combobox", { name: "Contacto (opcional)", exact: true }).waitFor();
  check("un proyecto nuevo usa el mismo buscador", true);

  console.log("Calendario");
  await page.goto(`${BASE}/bookings`);
  await page.getByRole("button", { name: "Agregar cita" }).click();
  field = picker(page, "Contacto asociado");
  await quickAdd(page, field, { typed: "Alianza Vidrios", kind: "Proveedor" });
  check("desde el calendario se agrega un proveedor", (await field.input.inputValue()) === "Alianza Vidrios");
  await shot(page, "calendario");
  const { slots } = must("huecos", await owner.call(`/api/calendar/availability?from=${new Date().toISOString().slice(0, 10)}&to=${new Date(Date.now() + 4 * 864e5).toISOString().slice(0, 10)}`));
  await page.locator("#cita-day").fill(slots.at(-1).dayIso);
  await page.locator("#cita-start").fill(slots.at(-1).time);
  await page.getByRole("button", { name: "Guardar cita" }).click();
  let booking;
  for (let i = 0; i < 40 && !booking; i++) {
    booking = must("citas", await owner.call("/api/bookings")).bookings[0];
    if (!booking) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  check("la cita queda con el proveedor", booking?.contact?.name === "Alianza Vidrios", booking);
  must("cambiar", await owner.call(`/api/bookings/${booking.id}`, "PATCH", { action: "update", contactId: ana.id, supplierId: null }));
  check("la cita cambia a un contacto", must("citas", await owner.call("/api/bookings")).bookings[0].contact.id === ana.id);

  console.log("Ofertas, cotizaciones, contratos, inventario y deudas");
  const reaches = async (path, open, label) => {
    await page.goto(`${BASE}${path}`);
    if (open) await page.getByRole("button", { name: open }).first().click();
    const target = picker(page, label);
    await target.input.waitFor({ timeout: 60_000 });
    await target.input.fill("ana");
    await target.option(/Ana/).first().waitFor();
    check(`${path} despliega nombres al escribir`, true);
    return target;
  };
  await reaches("/ofertas", "Agregar oferta", "Cliente o prospecto");
  await reaches("/quotes", /crear cotizaci/i, "Contacto asociado");
  field = await reaches("/contratos", null, "Cliente");
  await field.option(/Ana María/).click();
  await page.getByText("Datos de Ana María Pérez cargados en el contrato.").waitFor();
  check("elegir al cliente sigue llenando el contrato", true);

  console.log("Permisos");
  must("asesora", await owner.call("/api/settings/team", "POST", { name: "Marta", email: "marta@zorro.test", password: PASSWORD, role: "member" }));
  const marta = await user("marta@zorro.test");
  check("la asesora no ve clientes ajenos", must("ajenos", await marta.call("/api/contacts?by=name&q=ana")).contacts.length === 0);
  check("ni puede ligarlos a una tarea", (await marta.call("/api/tareas", "POST", { title: "x", contactId: ana.id })).status === 422);
  check("un proveedor inventado se rechaza", (await owner.call("/api/tareas", "POST", { title: "x", supplierId: "sup_nada" })).status === 422);
  check("contacto y proveedor a la vez se rechaza", (await owner.call("/api/tareas", "POST", { title: "x", supplierId: pinturas.id, contactId: ana.id })).status === 422);
  check("la asesora sí registra un crédito a un proveedor y lo ve",
    (await marta.call("/api/rentas/contratos", "POST", { supplierId: pinturas.id, tenantName: "x", monthlyRent: 100, startDate: "2027-01-01", endDate: "2027-02-01" })).status === 201
    && must("suyos", await marta.call("/api/rentas/contratos")).contracts.length === 1);
  const martaPage = await marta.context.newPage();
  await martaPage.goto(`${BASE}/tareas`);
  await martaPage.getByRole("button", { name: "Agregar tarea" }).click();
  field = picker(martaPage, "Contacto (opcional)");
  await field.input.fill("Nadie Nuevo");
  await martaPage.getByText("Nadie se llama").waitFor();
  await field.add.click();
  check("la asesora no ve el alta de proveedor, que es de administración", (await field.form.getByRole("button", { name: "Proveedor", exact: true }).count()) === 0 && (await field.form.getByRole("button", { name: "Prospecto", exact: true }).count()) === 1);
  must("borrar proveedor", await owner.call(`/api/suppliers/${pinturas.id}`, "DELETE"));
  check("borrar al proveedor conserva sus créditos con su nombre", must("créditos", await owner.call("/api/rentas/contratos")).contracts.some((c) => c.tenantName === "Pinturas Anáhuac" && c.supplierId === null));

  console.log("Celular");
  const phone = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, storageState: await owner.context.storageState(), isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const mobile = await phone.newPage();
  mobile.on("pageerror", (error) => errors.push(error.message));
  await mobile.goto(`${BASE}/tareas`);
  await mobile.getByRole("button", { name: "Opciones" }).tap();
  await mobile.getByRole("button", { name: "Agregar tarea" }).tap();
  field = picker(mobile, "Contacto (opcional)");
  await field.input.fill("ana");
  await field.option(/Anabel/).waitFor();
  await shot(mobile, "celular-lista");
  check("en el celular no hay desbordamiento", await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  check("el campo mide 16px y Safari no hace zoom", await field.input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 16));
  await field.option(/Anabel/).tap();
  check("se elige con un toque", (await field.input.inputValue()) === "Anabel Torres");
  await field.input.fill("Pepe Nuevo");
  await field.add.tap();
  await field.form.waitFor();
  await shot(mobile, "celular-alta");
  check("sin errores de JavaScript", errors.length === 0, errors);
} catch (error) {
  failures++;
  console.log(`  FAIL se interrumpió — ${error.message}`);
  if (SHOTS) for (const context of browser.contexts()) for (const page of context.pages()) await page.screenshot({ path: `${SHOTS}/fallo-${failures++}.png` }).catch(() => {});
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} fallos` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

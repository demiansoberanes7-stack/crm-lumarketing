/**
 * Prospectos de punta a punta: los tres orígenes, la conversión y lo que no debe
 * moverse. Guion: tests/e2e/us-prospectos.md
 *
 * Requiere la app local con una BD de pruebas VACÍA, GLOBAL_CHANNEL=on,
 * ALLOW_SIGNUP=true y los mocks de WhatsApp. SCREENSHOT_DIR guarda capturas.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-prospectos solo puede ejecutarse contra localhost");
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
  const call = async (path, method = "GET", data) => {
    const response = await context.request.fetch(`${BASE}${path}`, { method, data, headers: { origin: BASE } });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* CSV */ }
    return { status: response.status(), json, text };
  };
  must(`sesión de ${email}`, await call(`/api/auth/${signUp ? "sign-up" : "sign-in"}/email`, "POST", {
    email, password: PASSWORD, ...(signUp ? { name: email.split("@")[0] } : {}),
  }));
  return { context, call };
}
const names = async (session, estado) =>
  must(estado, await session.call(`/api/contacts?limit=50&estado=${estado}`)).contacts.map((c) => c.name).sort();

try {
  const owner = await user("e2e@zorro.test", true);
  must("whatsapp", await owner.call("/api/settings/whatsapp", "PUT", { wabaId: "waba-p", phoneNumberId: "pn-prospectos", token: "token-e2e-valido" }));
  must("asesora", await owner.call("/api/settings/team", "POST", { name: "Marta Asesora", email: "marta@zorro.test", password: PASSWORD, role: "member" }));
  const marta = await user("marta@zorro.test");
  const martaId = must("equipo", await owner.call("/api/members")).members.find((m) => m.name === "Marta Asesora").userId;
  const channel = must("canal", await owner.call("/api/settings/global-channel", "POST", { name: "Web", siteUrl: "https://web.example.test" }));
  must("página de la asesora", await owner.call("/api/settings/advisor-catalog/configs", "PUT", {
    userId: martaId, advisorSlug: "marta", visibilityMode: "public", selectionMode: "all", status: "published", headline: "Marta",
  }));
  const business = must("ajustes", await owner.call("/api/settings/business"));
  must("renombrar tipos", await owner.call("/api/settings/business", "PUT", {
    ...(business.settings ?? business), contactTypeLabels: { cliente: "Exclusiva", prospecto: "Venta" },
  }));
  const org = must("organización", await owner.call("/api/settings/organizations")).organizations[0].id;

  console.log("Los tres orígenes caen en Prospectos");
  const webForm = (requestId) => fetch(`${BASE}/api/lumark-connect/v1/clients`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-channel-key": channel.key, "x-channel-password": channel.password, "x-site-origin": "https://web.example.test" },
    body: JSON.stringify({ name: "Wendy Web", phone: "6641110001", email: "w@example.com", leadType: "propiedad", requestId }),
  });
  const landing = () => fetch(`${BASE}/api/catalog/public/${org}/marta/lead`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ nombre: "Lucía Landing", telefono: "6641110002", correo: "l@example.com", tipoCredito: "Infonavit", presupuesto: "2 millones", zonaInteres: "Playas", consentimiento: "true" }),
  });
  const inbound = (waMessageId, from = "5216641110003", name = "Beto Bandeja") => owner.call("/api/dev/wa-mock/inbound", "POST", {
    phoneNumberId: "pn-prospectos", from, name, type: "text", text: "Hola, busco casa", waMessageId,
  });
  check("formulario de la web: 201", (await webForm("solicitud-1")).status === 201);
  check("página de la asesora: 201", (await landing()).status === 201);
  must("mensaje entrante", await inbound(`wamid.p1.${Date.now()}`));
  const three = ["Beto Bandeja", "Lucía Landing", "Wendy Web"];
  let prospects = [];
  for (let i = 0; i < 40 && prospects.length < 3; i++) {
    prospects = await names(owner, "prospecto");
    if (prospects.length < 3) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  check("los tres están en Prospectos", JSON.stringify(prospects) === JSON.stringify(three), prospects);
  check("ninguno está en Clientes", (await names(owner, "cliente")).length === 0);
  check("la asesora solo ve el de su página", JSON.stringify(await names(marta, "prospecto")) === '["Lucía Landing"]', await names(marta, "prospecto"));

  must("Lucía escribe por WhatsApp", await inbound(`wamid.p3.${Date.now()}`, "5216641110002", "Lucía Landing"));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  check("quien llenó la página y luego escribe no se duplica", (await names(owner, "prospecto")).length === 3, await names(owner, "prospecto"));

  console.log("Pantalla y conversión");
  const page = await owner.context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${BASE}/prospectos`);
  const card = (name) => page.getByRole("button", { name: `Ver ficha de ${name}` });
  const row = (name) => page.locator("[data-contact-list] li").filter({ has: card(name) });
  await card("Wendy Web").waitFor({ timeout: 60_000 });
  check("el menú enlaza a Prospectos", await page.locator('a[href="/prospectos"]').first().isVisible());
  await card("Wendy Web").getByText("Venta", { exact: true }).waitFor();
  check("el botón no usa las etiquetas renombradas", (await row("Wendy Web").locator("[data-convert-contact]").innerText()).trim() === "Convertir a cliente");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/prospectos.png` });

  await page.route("**/api/contacts/ct_*", (route) => route.request().method() === "PATCH" ? route.abort() : route.continue());
  await row("Wendy Web").locator("[data-convert-contact]").click();
  await page.getByRole("alert").filter({ hasText: "No se pudo convertir a Wendy Web" }).waitFor();
  check("sin conexión avisa y no lo saca de la lista", await card("Wendy Web").isVisible() && (await names(owner, "cliente")).length === 0);
  await page.unroute("**/api/contacts/ct_*");

  await row("Wendy Web").locator("[data-convert-contact]").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("status").filter({ hasText: "Wendy Web ya está en Clientes" }).waitFor();
  await card("Wendy Web").waitFor({ state: "detached" });
  check("convertir (con teclado) lo saca de Prospectos", !(await names(owner, "prospecto")).includes("Wendy Web"));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/convertido.png` });
  await page.getByRole("link", { name: "Ver ficha" }).click();
  await page.getByText("Ficha del cliente").waitFor({ timeout: 60_000 });
  check("el aviso abre su ficha en Clientes", page.url().includes("/contacts"));

  await page.goto(`${BASE}/prospectos`);
  await card("Beto Bandeja").click();
  const sheet = page.getByRole("region", { name: "Ficha de Beto Bandeja" });
  await sheet.locator("[data-convert-contact]").waitFor();
  check("la ficha usa el mismo texto", (await sheet.locator("[data-convert-contact]").innerText()).trim() === "Convertir a cliente");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ficha-prospecto.png` });
  await sheet.locator("[data-convert-contact]").click();
  await sheet.waitFor({ state: "detached" });
  await page.getByRole("status").filter({ hasText: "Beto Bandeja ya está en Clientes" }).waitFor();
  check("también se convierte desde la ficha", (await names(owner, "cliente")).includes("Beto Bandeja"));

  const wendy = must("clientes", await owner.call("/api/contacts?estado=cliente&q=Wendy")).contacts[0];
  const inBoard = async (pipeline, id) => JSON.stringify(must("tablero", await owner.call(`/api/pipeline/board?pipeline=${pipeline}`))).includes(id);
  check("convertir no cambia su tipo ni su pipeline", wendy.tipo === "prospecto" && await inBoard("prospectos", wendy.id) && !(await inBoard("clientes", wendy.id)), wendy);
  check("conserva las notas del formulario", JSON.stringify(must("notas", await owner.call(`/api/contacts/${wendy.id}/notes`))).includes("w@example.com"));

  console.log("Lo que no debe moverse");
  check("un cliente que repite el formulario sigue en Clientes",
    (await webForm("solicitud-2")).status === 201 && (await names(owner, "cliente")).includes("Wendy Web") && !(await names(owner, "prospecto")).includes("Wendy Web"));
  must("segundo mensaje", await inbound(`wamid.p2.${Date.now()}`));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  check("un cliente que vuelve a escribir sigue en Clientes", !(await names(owner, "prospecto")).includes("Beto Bandeja"));

  const lucia = must("lucía", await marta.call("/api/contacts?estado=prospecto")).contacts[0];
  must("agregar al pipeline", await owner.call("/api/pipeline/leads?pipeline=clientes", "POST", { contactId: lucia.id }));
  const luciaNow = async () => must("lucía", await marta.call(`/api/contacts/${lucia.id}`)).contact;
  check("una oportunidad en el pipeline Exclusiva no convierte a nadie", await inBoard("clientes", lucia.id) && (await luciaNow()).estado === "prospecto", await luciaNow());
  must("tipo a Venta", await marta.call(`/api/contacts/${lucia.id}`, "PATCH", { tipo: "prospecto" }));
  check("editar el tipo mueve de pipeline y no convierte", (await luciaNow()).estado === "prospecto" && await inBoard("prospectos", lucia.id) && !(await inBoard("clientes", lucia.id)));
  must("tipo a Exclusiva", await marta.call(`/api/contacts/${lucia.id}`, "PATCH", { tipo: "cliente" }));
  check("ser Exclusiva tampoco la hace cliente", (await luciaNow()).tipo === "cliente" && (await luciaNow()).estado === "prospecto", await luciaNow());
  check("la asesora convierte a su prospecto", (await marta.call(`/api/contacts/${lucia.id}`, "PATCH", { estado: "cliente" })).status === 200);
  await page.goto(`${BASE}/contacts`);
  await card("Lucía Landing").waitFor({ timeout: 60_000 });
  await card("Lucía Landing").getByRole("button", { name: /acciones|opciones|más/i }).click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/regresar.png` });
  await page.getByRole("button", { name: "Regresar a Prospectos" }).click();
  await card("Lucía Landing").waitFor({ state: "detached" });
  check("«Regresar a Prospectos» deshace la conversión y conserva el tipo", (await luciaNow()).estado === "prospecto" && (await luciaNow()).tipo === "cliente", await luciaNow());
  check("la asesora no convierte a uno ajeno", (await marta.call(`/api/contacts/${wendy.id}`, "PATCH", { estado: "cliente" })).status === 404);

  console.log("Tipo Renta");
  check("guardar solo dos etiquetas conserva Renta", must("etiquetas", await owner.call("/api/contact-type-labels")).labels.renta === "Renta");
  await page.goto(`${BASE}/settings/business`);
  await page.locator("#bs-contact-label-rental").fill("Arrendamiento");
  if (SHOTS) await page.locator("section[aria-labelledby=bs-contact-labels-title]").screenshot({ path: `${SHOTS}/etiquetas.png` });
  await page.getByRole("button", { name: /^Guardar/ }).first().click();
  for (let i = 0; i < 40 && (await owner.call("/api/contact-type-labels")).json.labels.renta !== "Arrendamiento"; i++) await page.waitForTimeout(250);
  check("la etiqueta se renombra desde Configuración", (await owner.call("/api/contact-type-labels")).json.labels.renta === "Arrendamiento");
  await page.goto(`${BASE}/contacts`);
  await card("Wendy Web").waitFor({ timeout: 60_000 });
  await card("Wendy Web").getByRole("button", { name: "Acciones" }).click();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await page.locator("#edit-tipo").selectOption({ label: "Arrendamiento" });
  await page.getByText("pipeline asociado a «Arrendamiento»").scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/tipo-renta.png` });
  const wendyNow = async () => must("wendy", await owner.call(`/api/contacts/${wendy.id}`)).contact;
  for (let i = 0; i < 4 && await page.getByRole("button", { name: "Siguiente" }).isVisible(); i++) await page.getByRole("button", { name: "Siguiente" }).click();
  await page.getByRole("button", { name: /^Guardar( cambios)?$/ }).click();
  for (let i = 0; i < 40 && (await wendyNow()).tipo !== "renta"; i++) await page.waitForTimeout(250);
  check("editar el tipo a Renta la guarda y sigue en Clientes", (await wendyNow()).tipo === "renta" && (await wendyNow()).estado === "cliente", await wendyNow());
  check("su oportunidad queda solo en el pipeline de Renta", await inBoard("renta", wendy.id) && !(await inBoard("prospectos", wendy.id)) && !(await inBoard("clientes", wendy.id)));
  must("Wendy escribe", await inbound(`wamid.p4.${Date.now()}`, "5216641110001", "Wendy Web"));
  await page.waitForTimeout(1500);
  check("un mensaje nuevo no la saca de Renta", (await wendyNow()).tipo === "renta" && !(await inBoard("prospectos", wendy.id)));
  await page.goto(`${BASE}/pipeline?pipeline=renta`);
  await page.getByText("Wendy Web").first().waitFor({ timeout: 60_000 });
  check("el tablero muestra el nombre nuevo y sus etapas", /Arrendamiento/.test(await page.locator("body").innerText()) && /Revisión de documentos/i.test(await page.locator("body").innerText()));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pipeline-renta.png` });
  must("alta en Renta", await owner.call("/api/contacts", "POST", { name: "Rita Renta", phone: "5216641110010", isCustomer: false, tipo: "renta" }));
  const rita = must("rita", await owner.call("/api/contacts?estado=prospecto&q=Rita")).contacts[0];
  check("un prospecto nace en Renta con su pipeline", rita?.tipo === "renta" && await inBoard("renta", rita.id));

  console.log("Alta, importación, exportación y buscador");
  must("importar", await owner.call("/api/contacts/import", "POST", { csv: "nombre,telefono\nPaco Importado,5216641110004", estado: "prospecto" }));
  check("importar desde Prospectos crea prospectos", (await names(owner, "prospecto")).includes("Paco Importado"));
  const csv = (await owner.call("/api/contacts/export?estado=prospecto")).text;
  check("exportar solo lleva prospectos", csv.includes("Paco Importado") && !csv.includes("Wendy Web"), csv);
  const found = must("buscador", await owner.call("/api/search?q=Paco")).results.find((r) => r.title === "Paco Importado" && r.href.includes("contact="));
  check("el buscador lleva a Prospectos", found?.href.startsWith("/prospectos?contact="), found);
  await page.goto(`${BASE}/prospectos`);
  await page.getByRole("button", { name: "Agregar prospecto" }).click();
  await page.getByRole("button", { name: "Guardar prospecto", exact: true }).waitFor();
  const tipoField = page.locator("#nc-tipo");
  const tipoText = await tipoField.evaluate((el) => el.value || el.textContent);
  check("el alta es de prospecto y propone el tipo Venta", /Venta|prospecto/.test(tipoText), tipoText);
  await page.keyboard.press("Escape");
  must("alta por tipo", await owner.call("/api/contacts", "POST", { name: "Eva Exclusiva", phone: "5216641110009", isCustomer: false, tipo: "cliente" }));
  check("un prospecto puede nacer como Exclusiva", (await names(owner, "prospecto")).includes("Eva Exclusiva"));

  const phone = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, storageState: await owner.context.storageState(), isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const mobile = await phone.newPage();
  await mobile.goto(`${BASE}/prospectos`);
  await mobile.locator("[data-contact-list] li").first().waitFor({ timeout: 60_000 });
  check("en el celular no hay desbordamiento", await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (SHOTS) await mobile.screenshot({ path: `${SHOTS}/prospectos-celular.png` });
  check("sin errores de JavaScript", errors.length === 0, errors);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} fallos` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

/**
 * E2E de las correcciones de la auditoría de diciembre: permisos del asesor,
 * montos grandes, citas simultáneas, contraseñas, bloqueo de cuentas, formulario
 * público del asesor y pantallas de celular.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true y AGENDA=on.
 */
import { chromium } from "playwright";
import { sinAccesosRapidos } from "./lib/accesos-rapidos.mjs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-correcciones solo puede ejecutarse contra localhost");
}

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}

const PASSWORD = "password-e2e-123";
const run = Date.now().toString(36);
const emailOf = (name) => `${name}-${run}@e2e.test`;

/** Un navegador: conserva sus cookies entre llamadas. */
function browserSession() {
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
  call.signIn = (email, password = PASSWORD) => call("/api/auth/sign-in/email", "POST", { email, password });
  return call;
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};

const owner = browserSession();
must("alta", await owner("/api/auth/sign-up/email", "POST", { email: emailOf("duena"), password: PASSWORD, name: "Dueña" }));
must("negocio", await owner("/api/auth/organization", "POST", { name: `Correcciones ${run}` }));
for (const [name, role] of [["maria", "member"], ["pedro", "member"], ["admin", "admin"]]) {
  must(name, await owner("/api/settings/team", "POST", { name, email: emailOf(name), password: PASSWORD, role }));
}
const members = must("miembros", await owner("/api/members")).members;
const userId = (name) => members.find((member) => member.email === emailOf(name)).userId;
const [maria, pedro, admin] = [browserSession(), browserSession(), browserSession()];
must("maria", await maria.signIn(emailOf("maria")));
must("pedro", await pedro.signIn(emailOf("pedro")));
must("admin", await admin.signIn(emailOf("admin")));

const contact = async (name, phone, owner_) =>
  must(name, await owner("/api/contacts", "POST", { name, phone, assignedUserId: userId(owner_) })).contact.id;
const deMaria = await contact("María Núñez", "6641230001", "maria");
const dePedro = await contact("Rogelio Secreto", "6641230002", "pedro");

// ── Permisos ──
const propiedad = must("propiedad", await owner("/api/catalog", "POST", {
  name: "Casa de Pedro", tipo: "inmueble", price: 250_000_000, assignedUserId: userId("pedro"),
  caracteristicas: { Operación: "Venta", Ciudad: "Tijuana" },
})).product.id;
const buscar = async (call, q) => JSON.stringify(must("buscar", await call(`/api/search?q=${encodeURIComponent(q)}`)));
check("el buscador no enseña clientes ajenos al asesor", !(await buscar(maria, "Rogelio")).includes("Rogelio"));
check("el buscador ignora acentos", (await buscar(maria, "maria nunez")).includes("María Núñez"));
let res = await maria(`/api/catalog/${propiedad}`, "PATCH", { price: 1 });
check("un asesor no cambia el precio de otro", res.status >= 400, res);
res = await maria("/api/branches", "POST", { name: "Sucursal pirata" });
check("un asesor no crea sucursales", res.status === 403, res);
res = await maria("/api/settings/team");
check("un asesor no ve el equipo", res.status === 403, res);
res = await admin("/api/settings/team");
check("un administrador sí administra el equipo", res.status === 200 && res.json.members.length === 4, res);

// ── Montos ──
res = await owner("/api/catalog", "POST", { name: "Desarrollo", tipo: "inmueble", price: 9_000_000_000 });
check("acepta un precio de 90 millones", res.status < 300 && must("producto", await owner(`/api/catalog/${res.json.product.id}`)).product.price === 9_000_000_000, res);
res = await owner("/api/quotes", "POST", { contactId: deMaria, items: [{ name: "Terreno", quantity: 3, unitPrice: 2_000_000_000 }] });
check("acepta una cotización que suma 60 millones", res.status < 300, res);
res = await maria("/api/quotes", "POST", { contactId: dePedro, items: [{ name: "X", quantity: 1, unitPrice: 100 }] });
check("un asesor no cotiza a un cliente ajeno", res.status === 422, res);

// ── Citas simultáneas ──
const start = new Date(Date.now() + 5 * 86_400_000);
start.setUTCHours(18, 0, 0, 0);
const cita = (name, contactId, offsetMinutes = 0) => owner("/api/bookings", "POST", {
  kind: "session", activityType: "cita", contactId, title: `Cita ${name}`, durationMinutes: 60,
  startUtc: new Date(start.getTime() + offsetMinutes * 60_000).toISOString(), assignedUserId: userId(name),
});
const citaMaria = await cita("maria", deMaria);
const citaPedro = await cita("pedro", dePedro);
check("dos asesores atienden a la misma hora", citaMaria.status === 201 && citaPedro.status === 201, [citaMaria, citaPedro]);
res = await cita("maria", deMaria, 30);
check("la misma asesora no puede traslaparse", res.status === 409, res);
const agenda = must("agenda", await owner(`/api/bookings?from=${start.toISOString().slice(0, 10)}&to=${start.toISOString().slice(0, 10)}`));
const idPedro = agenda.bookings.find((booking) => booking.title === "Cita pedro")?.id;
res = await maria(`/api/bookings/${idPedro}`, "PATCH", { action: "cancel" });
check("un asesor no cancela la cita de otro", res.status >= 403 && res.status <= 404, res);
res = await owner(`/api/bookings/${idPedro}`, "PATCH", { action: "update", userId: userId("maria") });
check("reasignar a quien ya tiene cita se rechaza", res.status === 409, res);
const horas = async (query) => must("huecos", await owner(`/api/calendar/availability?from=${start.toISOString().slice(0, 10)}&to=${start.toISOString().slice(0, 10)}${query}`)).slots.map((slot) => slot.startUtc);
check("los huecos descuentan las citas de quien atiende", !(await horas(`&assignedUserId=${userId("maria")}`)).includes(start.toISOString()));

// ── Contraseñas ──
res = await maria("/api/account/password", "POST", { currentPassword: "equivocada", newPassword: "nueva-clave-123" });
check("cambiar la contraseña exige la actual", res.status === 422, res);
const otroEquipo = browserSession();
must("otro equipo", await otroEquipo.signIn(emailOf("maria")));
res = await maria("/api/account/password", "POST", { currentPassword: PASSWORD, newPassword: "nueva-clave-123" });
check("cada quien cambia su contraseña", res.status === 200, res);
check("esta pantalla sigue abierta", (await maria("/api/members")).status === 200);
check("las demás sesiones se cierran", (await otroEquipo("/api/members")).status === 401);
check("la contraseña anterior ya no entra", (await browserSession().signIn(emailOf("maria"))).status === 401);

const equipo = must("equipo", await owner("/api/settings/team")).members;
const memberId = (name) => equipo.find((member) => member.email === emailOf(name)).id;
res = await admin("/api/settings/team", "PATCH", { memberId: memberId("duena"), password: "tomo-el-control" });
check("nadie cambia la contraseña del propietario", res.status === 403, res);
res = await pedro("/api/settings/team", "PATCH", { memberId: memberId("maria"), password: "tomo-el-control" });
check("un asesor no cambia contraseñas ajenas", res.status === 403, res);

// ── Bloqueo por intentos ──
const extrano = browserSession();
let ultimo;
for (let i = 0; i < 11; i += 1) ultimo = await extrano.signIn(emailOf("pedro"), "adivinando");
check("un extraño queda bloqueado tras diez intentos", ultimo.status === 429, ultimo);
check("Pedro sigue entrando desde su navegador", (await pedro.signIn(emailOf("pedro"))).status === 200);
res = await admin("/api/settings/team", "PATCH", { memberId: memberId("pedro"), password: "temporal-1234" });
check("el administrador pone una contraseña temporal", res.status === 200, res);
check("y con ella Pedro entra en un equipo nuevo", (await browserSession().signIn(emailOf("pedro"), "temporal-1234")).status === 200);
check("la sesión anterior de Pedro se cerró", (await pedro("/api/members")).status === 401);

// ── Formulario público del asesor ──
must("catálogo", await owner("/api/settings/advisor-catalog/configs", "PUT", {
  userId: userId("maria"), advisorSlug: `maria-${run}`, visibilityMode: "public", selectionMode: "all",
  status: "published", headline: "María",
}));
const org = must("organizaciones", await owner("/api/settings/organizations")).organizations[0].id;
const solicitud = (telefono, headers = {}) => fetch(`${BASE}/api/catalog/public/${org}/maria-${run}/lead`, {
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify({ nombre: "Lucía Web", telefono, correo: "Lucia@Web.test", tipoCredito: "Infonavit", presupuesto: "2 millones", zonaInteres: "Playas", consentimiento: "true" }),
}).then(async (response) => ({ status: response.status, json: await response.json().catch(() => null) }));
res = await solicitud("6645550001");
check("el formulario registra la solicitud", res.status === 201, res);
const lucia = must("clientes", await owner("/api/contacts?q=Luc%C3%ADa")).contacts.find((item) => item.name === "Lucía Web");
const detalle = JSON.stringify(must("lucia", await owner(`/api/contacts/${lucia?.id}`)));
check("guarda el correo en la ficha", detalle.includes("lucia@web.test"), detalle);
const consentimientos = must("consentimientos", await owner("/api/settings/consents"));
check("registra el consentimiento", consentimientos.history.some((event) => event.contactId === lucia?.id && event.consent === "contacto_solicitud"), consentimientos.history);
res = await solicitud("6641230001");
const notas = JSON.stringify(must("notas", await owner(`/api/contacts/${deMaria}/notes`)));
check("si ya es cliente, suma la nota y no la pierde", res.status === 201 && notas.includes("Zona de interés"), res);
let bloqueado = false;
for (let i = 0; i < 45 && !bloqueado; i += 1) {
  bloqueado = (await solicitud("6645550002", { "x-forwarded-for": `10.0.0.${i}` })).status === 429;
}
check("cambiar la IP escrita no evade el límite", bloqueado);

// ── Pantallas ──
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const open = async (session, options) => {
    const context = await browser.newContext({ serviceWorkers: "block", ...options });
    await sinAccesosRapidos(context);
    await context.addCookies([...session.jar].map(([name, value]) => ({ name, value, url: BASE })));
    return context;
  };
  const phone = await open(owner, { viewport: { width: 390, height: 844 } });
  const page = await phone.newPage();
  for (const path of ["/inicio", "/automations", "/cuenta", "/settings/team"]) {
    await page.goto(BASE + path, { waitUntil: "load", timeout: 90_000 });
    await page.waitForTimeout(1200);
    const measure = () => page.evaluate(() => {
      const main = document.querySelector("main");
      return Math.max(document.documentElement.scrollWidth - innerWidth, main ? main.scrollWidth - main.clientWidth : 0);
    });
    // `next dev` recarga la página cuando termina de compilar otra ruta.
    const extra = await measure().catch(() => page.waitForLoadState("load").then(measure));
    check(`${path} cabe en el celular`, extra <= 2, extra);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/movil${path.replaceAll("/", "_")}.png` });
  }
  await page.goto(`${BASE}/automations`, { waitUntil: "load" });
  const flows = page.getByRole("button", { name: /flujos visuales|editor|constructor/i }).first();
  if (await flows.isVisible().catch(() => false)) await flows.click();
  await page.getByRole("button", { name: "Configurar", exact: true }).click();
  check("en el celular se puede configurar un paso", await page.getByText("Configurar nodo").isVisible());
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/movil_configurar.png` });
  await phone.close();

  const lejos = await open(owner, { viewport: { width: 1280, height: 900 }, timezoneId: "Asia/Tokyo" });
  const dashboard = await lejos.newPage();
  await dashboard.goto(`${BASE}/dashboard`, { waitUntil: "load", timeout: 90_000 });
  const zona = must("negocio", await owner("/api/dashboard/ops?period=30d")).timezone;
  const esperada = new Intl.DateTimeFormat("es-MX", { hour: "2-digit", minute: "2-digit", timeZone: zona }).format(start);
  const linea = dashboard.locator("li", { hasText: "Cita maria" }).first();
  await linea.waitFor({ timeout: 30_000 });
  const plano = (text) => text.replace(/\s/g, "");
  check("la cita sale con la hora del negocio, no la del equipo", plano(await linea.innerText()).includes(plano(esperada)), [await linea.innerText(), esperada]);
  await lejos.close();

  // Negocio sin conversaciones: la Bandeja no ofrece datos falsos.
  const nueva = browserSession();
  must("alta vacía", await nueva("/api/auth/sign-up/email", "POST", { email: emailOf("vacia"), password: PASSWORD, name: "Vacía" }));
  must("negocio vacío", await nueva("/api/auth/organization", "POST", { name: `Vacío ${run}` }));
  check("la ruta de la demo ya no existe", (await nueva("/api/seed/demo", "POST")).status === 404);
  const vacia = await open(nueva, { viewport: { width: 390, height: 844 } });
  const bandeja = await vacia.newPage();
  await bandeja.goto(`${BASE}/inbox`, { waitUntil: "load", timeout: 90_000 });
  await bandeja.getByText("Sin conversaciones todavía").waitFor({ timeout: 30_000 });
  check("la Bandeja vacía no ofrece cargar la demo", (await bandeja.getByRole("button", { name: /demo/i }).count()) === 0);
  if (process.env.E2E_SHOTS) await bandeja.screenshot({ path: `${process.env.E2E_SHOTS}/bandeja_vacia.png` });
  await bandeja.getByRole("button", { name: "Opciones" }).click();
  const chips = bandeja.locator("button[data-channel]");
  check("la Bandeja muestra filtros de canal", (await chips.count()) > 0);
  await chips.last().click();
  check("cada filtro de canal filtra", (await chips.last().getAttribute("aria-pressed")) === "true");

  // Ajustes → Correo: solo la gestión de cuentas; el buzón vive en la Bandeja.
  const cuentas = [{ id: "em_1", label: "Ventas", email: "ventas@e2e.test", enabled: true, imapHost: "i", imapPort: 993, smtpHost: "s", smtpPort: 465, username: "v" }];
  await bandeja.route("**/api/email/accounts", (route) => route.fulfill({ json: { accounts: cuentas } }));
  await bandeja.route("**/api/email/accounts/em_1", (route) => {
    cuentas[0].enabled = route.request().postDataJSON().enabled;
    return route.fulfill({ json: { ok: true } });
  });
  await bandeja.goto(`${BASE}/settings/email`, { waitUntil: "load", timeout: 90_000 });
  await bandeja.getByText("ventas@e2e.test").waitFor({ timeout: 30_000 });
  check("Ajustes → Correo no repite los botones del buzón", (await bandeja.getByRole("button", { name: /Redactar|Bandeja de entrada/ }).count()) === 0);
  await bandeja.getByRole("button", { name: "Apagar", exact: true }).click();
  await bandeja.getByRole("button", { name: "Encender", exact: true }).waitFor({ timeout: 10_000 });
  check("una cuenta de correo se apaga desde Ajustes", cuentas[0].enabled === false);
  await bandeja.getByRole("button", { name: "Agregar cuenta" }).click();
  await bandeja.locator("input[type=password]").first().waitFor({ timeout: 10_000 });
  check("Agregar cuenta abre el formulario", true);
  if (process.env.E2E_SHOTS) {
    await bandeja.reload({ waitUntil: "load" });
    await bandeja.getByText("ventas@e2e.test").waitFor();
    await bandeja.screenshot({ path: `${process.env.E2E_SHOTS}/ajustes_correo.png` });
  }
  await vacia.close();
} finally {
  await browser.close();
}

if (failures) {
  console.error(`${failures} comprobación(es) fallaron`);
  process.exit(1);
}
console.log("Todo bien");

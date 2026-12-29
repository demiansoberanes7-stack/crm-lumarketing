/**
 * E2E de la captura de propiedades con una cuenta de miembro: la ficha queda a
 * su nombre, las fotos suben con ella y, si una falla, no se pierde. También
 * el campo único de Google Maps, varios créditos, baños 1.5, el estatus y la ruta.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true.
 * SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-captura-propiedad solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
async function session(viewport) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  context.setDefaultTimeout(20_000);
  await context.route("**/api/events*", (route) => route.abort());
  const api = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  return { context, api };
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};

const owner = await session({ width: 1440, height: 1000 });
must("alta", await owner.api("/api/auth/sign-up/email", "POST", { email: `duena-${run}@e2e.test`, password: PASSWORD, name: "Dueña" }));
must("negocio", await owner.api("/api/auth/organization", "POST", { name: `Captura ${run}` }));
for (const name of ["maria", "pedro"]) {
  must(name, await owner.api("/api/settings/team", "POST", { name, email: `${name}-${run}@e2e.test`, password: PASSWORD, role: "member" }));
}
const members = must("miembros", await owner.api("/api/members")).members;
const idOf = (name) => members.find((member) => member.email === `${name}-${run}@e2e.test`).userId;
const phone = { width: 390, height: 844 };
const maria = await session(phone);
const pedro = await session(phone);
must("maria", await maria.api("/api/auth/sign-in/email", "POST", { email: `maria-${run}@e2e.test`, password: PASSWORD }));
must("pedro", await pedro.api("/api/auth/sign-in/email", "POST", { email: `pedro-${run}@e2e.test`, password: PASSWORD }));
const listed = async (who, name) => must("lista", await who.api("/api/catalog")).products.find((product) => product.name === name);

const page = await maria.context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const photo = async (color) => Buffer.from(await page.evaluate((fill) => {
  const canvas = document.createElement("canvas");
  canvas.width = 800; canvas.height = 600;
  const context = canvas.getContext("2d");
  context.fillStyle = fill; context.fillRect(0, 0, 800, 600);
  return canvas.toDataURL("image/jpeg").split(",")[1];
}, color), "base64");

await page.goto(`${BASE}/catalog`, { waitUntil: "networkidle" });
const dialog = page.getByRole("dialog", { name: /^(Agregar|Editar) propiedad$/ });
/** En el teléfono los botones del formulario vuelven al tocar «Listo». */
const press = async (name) => {
  const done = page.getByRole("button", { name: "Listo", exact: true });
  // Al salir de un campo la barra se quita sola un instante después.
  if (await done.isVisible()) await done.click({ timeout: 1_000 }).catch(() => undefined);
  await done.waitFor({ state: "detached" });
  await dialog.getByRole("button", { name, exact: true }).click();
};
const next = () => press("Siguiente");

// ── Alta con fotos desde una cuenta de miembro, con una foto que falla ──
const titulo = "CASA EN VENTA | CAMINO VERDE, TIJUANA";
await page.getByRole("button", { name: "Opciones" }).click();
await page.getByRole("button", { name: "Agregar propiedad" }).first().click();
await page.locator("[data-register-option=manual]").click();
const enlace = "https://maps.app.goo.gl/jFAf4Ya7kqfA3ReH6";
await page.route("**/api/catalog/location-from-map-url", (route) =>
  route.fulfill({ json: { location: { canonicalUrl: enlace, query: null, latitude: "32.5014766", longitude: "-116.8568329" } } }));
await page.route("https://nominatim.openstreetmap.org/**", (route) =>
  route.fulfill({ json: { place_id: 1, display_name: "Calle Uno, Tijuana", lat: "32.6", lon: "-116.9", address: { city: "Tijuana", state: "Baja California", road: "Calle Uno" } } }));
const mapa = dialog.getByLabel("Pega una URL de Google Maps o busca una dirección");
check("solo queda un campo de Google Maps", await dialog.getByText("Enlace original de Google Maps").count() === 0);
await mapa.fill(enlace);
await dialog.getByRole("button", { name: "Buscar en mapa" }).click();
await dialog.getByText("Ubicación cargada").waitFor();
check("el enlace se queda en el mismo campo", (await mapa.inputValue()) === enlace, await mapa.inputValue());
check("llena la dirección", (await dialog.getByLabel("Ciudad").inputValue()) === "Tijuana");
await shot("mapa-un-campo");
await dialog.getByLabel("Colonia / fraccionamiento").fill("Camino Verde");
await dialog.getByLabel("Tipo de propiedad", { exact: true }).selectOption("Casa");
await dialog.getByLabel("Precio *").fill("1500000");
const creditos = dialog.getByRole("group", { name: "Tipo de financiamiento" });
for (const name of ["Infonavit", "Bancario", "Contado"]) await creditos.getByLabel(name).check();
check("palomea varios créditos a la vez", await creditos.getByRole("checkbox", { checked: true }).count() === 3);
await creditos.scrollIntoViewIfNeeded();
await shot("varios-creditos");
await next();
await dialog.getByLabel("Baños").fill("1,5");
check("acepta un baño y medio", (await dialog.getByLabel("Baños").inputValue()) === "1.5" && await dialog.getByLabel("Medios baños").count() === 0);
await dialog.getByLabel("Baños").scrollIntoViewIfNeeded();
await shot("banos-en-un-campo");
await dialog.getByRole("heading", { name: "Información adicional" }).waitFor();
check("ya no dice «Descripción comercial»", await dialog.getByText("Descripción comercial").count() === 0);
await next();
await dialog.locator('input[type="file"]').setInputFiles([
  { name: "fachada.jpg", mimeType: "image/jpeg", buffer: await photo("#a33") },
  { name: "sala.jpg", mimeType: "image/jpeg", buffer: await photo("#3a3") },
  { name: "patio.jpg", mimeType: "image/jpeg", buffer: await photo("#33a") },
]);
await dialog.getByText("patio.jpg").waitFor();
await next();
let uploads = 0;
await page.route("**/api/catalog/*/images", (route) =>
  route.request().method() === "POST" && ++uploads === 2 ? route.abort() : route.fallback());
await press("Guardar propiedad");
await dialog.getByRole("alert").filter({ hasText: "sala.jpg" }).waitFor();
check("la foto que falló y la que faltaba siguen en el formulario",
  await dialog.getByText("sala.jpg", { exact: true }).isVisible() && await dialog.getByText("patio.jpg", { exact: true }).isVisible() && await dialog.getByText("fachada.jpg", { exact: true }).count() === 0);
await dialog.getByText("Estas fotos aún no se suben").scrollIntoViewIfNeeded();
await shot("foto-por-reintentar");
await page.unroute("**/api/catalog/*/images");
await next();
await press("Guardar cambios");
await dialog.waitFor({ state: "hidden" });
const casa = await listed(maria, titulo);
check("la propiedad queda a nombre de quien la captura", casa?.assignedUserId === idOf("maria"), casa);
check("suben las tres fotos sin duplicar la ficha", casa?.images.length === 3 && must("lista", await maria.api("/api/catalog")).products.length === 1, casa?.images);
const datos = casa.caracteristicas;
check("guarda enlace, punto exacto, créditos y baños",
  datos._enlaceGoogleMaps === enlace && datos.Latitud === "32.5014766" && datos.Financiamiento === "Infonavit, Bancario, Contado" && datos.Baños === "1.5", datos);
check("otro miembro no la ve", !(await listed(pedro, titulo)));

// ── Las que ya se habían guardado sin asesor ──
must("quitar asesor", await owner.api(`/api/catalog/${casa.id}`, "PATCH", { assignedUserId: null }));
const images = await maria.api(`/api/catalog/${casa.id}/images`);
check("quien la capturó sigue viendo sus fotos sin asesor", images.json?.images?.length === 3, images);
const form = { file: { name: "extra.jpg", mimeType: "image/jpeg", buffer: await photo("#aa3") } };
const post = (who) => who.context.request.post(`${BASE}/api/catalog/${casa.id}/images`, { headers: { origin: BASE }, multipart: form });
check("quien la capturó puede añadirle fotos", (await post(maria)).status() === 201);
check("quien la capturó puede editarla", (await maria.api(`/api/catalog/${casa.id}`, "PATCH", { description: "Lista" })).status === 200);
check("otro miembro ve las fotos pero no las cambia", (await pedro.api(`/api/catalog/${casa.id}/images`)).status === 200 && (await post(pedro)).status() === 403);
check("otro miembro no cambia el precio", (await pedro.api(`/api/catalog/${casa.id}`, "PATCH", { price: 1 })).status === 403);
const ajena = must("alta a nombre ajeno", await maria.api("/api/catalog", "POST", { name: "Otra", tipo: "inmueble", price: 1, assignedUserId: idOf("pedro") })).product.id;
check("un miembro solo captura a su nombre", (await listed(maria, "Otra"))?.id === ajena);

// ── Estatus ──
const cambia = async (who, estado) => (await who.api(`/api/catalog/${casa.id}`, "PATCH", { estado })).status;
check("otro miembro cambia el estatus de una propiedad de todos", await cambia(pedro, "reservado") === 200);
check("vendida deja de publicarse", await cambia(pedro, "vendido") === 200 && (await listed(maria, titulo)).available === false);
check("un miembro la regresa a venta", await cambia(pedro, "disponible") === 200 && (await listed(maria, titulo)).available === true);
must("retirar", await owner.api(`/api/catalog/${casa.id}`, "PATCH", { estado: "retirado" }));
check("lo que retiró administración no lo reactiva un miembro", await cambia(maria, "disponible") === 403);
must("reactivar y ocultar", await owner.api(`/api/catalog/${casa.id}`, "PATCH", { estado: "disponible", available: false }));
check("lo oculto a mano sigue oculto", await cambia(maria, "reservado") === 200 && (await listed(maria, titulo)).available === false);
must("asignar", await owner.api(`/api/catalog/${casa.id}`, "PATCH", { assignedUserId: idOf("maria"), estado: "disponible", available: true }));
check("nadie cambia el estatus de la propiedad de otro", await cambia(pedro, "vendido") === 404);

await page.goto(`${BASE}/catalog`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: `Ver ficha de ${titulo}` }).click();
const ficha = page.getByRole("dialog", { name: "Ficha de propiedad" });
const guardado = page.waitForResponse((res) => res.url().endsWith(`/api/catalog/${casa.id}`) && res.request().method() === "PATCH");
await ficha.getByLabel("Cambiar estatus").selectOption("reservado");
check("el miembro cambia el estatus desde la ficha", (await guardado).status() === 200 && (await listed(maria, titulo)).estado === "reservado");
const ruta = ficha.getByRole("link", { name: "Abrir ruta en Google Maps" });
check("la ruta sale de donde está el asesor y llega al punto exacto",
  (await ruta.getAttribute("href")) === `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent("32.5014766,-116.8568329")}&travelmode=driving`, await ruta.getAttribute("href"));
check("la ficha no enseña el enlace crudo", !(await ficha.textContent()).includes("_enlace"));
await ruta.scrollIntoViewIfNeeded();
await shot("ruta");

// ── Fichas anteriores con «Medios baños» aparte ──
must("anterior", await maria.api("/api/catalog", "POST", { name: "Anterior", tipo: "inmueble", price: 1, caracteristicas: { Baños: "2", "Medios baños": "1" } }));
check("las fichas anteriores se leen con el total", (await listed(maria, "Anterior")).caracteristicas.Baños === "2.5");

// ── La ficha no enseña al cliente que la compró ──
const cliente = must("cliente", await owner.api("/api/contacts", "POST", { name: "Olivia Compradora", phone: "6641239999" })).contact.id;
must("cierre", await owner.api(`/api/contacts/${cliente}/cierres`, "POST", { productId: casa.id }));
const admin = await owner.context.newPage();
await admin.goto(`${BASE}/catalog`, { waitUntil: "networkidle" });
await admin.getByRole("button", { name: `Ver ficha de ${titulo}` }).click();
const fichaAdmin = admin.getByRole("dialog", { name: "Ficha de propiedad" });
await fichaAdmin.getByText("Propietario", { exact: true }).waitFor();
const textoAdmin = await fichaAdmin.textContent();
check("la ficha no trae «Contacto relacionado» y conserva «Propietario»", !/Contacto relacionado|Olivia Compradora/.test(textoAdmin), textoAdmin);
if (SHOTS) {
  await fichaAdmin.getByText("Propietario", { exact: true }).scrollIntoViewIfNeeded();
  await admin.screenshot({ path: `${SHOTS}/sin-contacto-relacionado.png` });
}

// ── Los textos de una propiedad no pasan a otra ──
const textos = { "Villa Uno": "Texto de Villa Uno", "Cuarto Dos": "Texto de Cuarto Dos" };
const pares = {};
for (const [name, description] of Object.entries(textos)) {
  pares[name] = must(name, await owner.api("/api/catalog", "POST", { name, tipo: "inmueble", price: 100, description })).product.id;
}
await admin.goto(`${BASE}/catalog`, { waitUntil: "networkidle" });
const formulario = admin.getByRole("dialog", { name: /^(Agregar|Editar) propiedad$/ });
// Se avanza o regresa con los botones hasta el paso que dice el encabezado.
const PASOS = ["Ubicación", "Características", "Multimedia", "Publicación"];
const paso = async (name) => {
  for (let i = 0; i < 4; i++) {
    const actual = Number((await formulario.getByText(/^Paso \d de 4/).innerText()).match(/\d/)[0]) - 1;
    const meta = PASOS.findIndex((item) => name.startsWith(item));
    if (actual === meta) return;
    await formulario.getByRole("button", { name: actual < meta ? "Siguiente" : "Anterior", exact: true }).click();
  }
};
const cancelar = async () => {
  await formulario.getByRole("button", { name: "Más acciones" }).click();
  await formulario.getByRole("menuitem", { name: "Cancelar" }).click();
};
const abrirEdicion = async (name) => {
  await admin.getByRole("button", { name: `Ver ficha de ${name}` }).getByText(name, { exact: true }).click();
  await fichaAdmin.getByRole("button", { name: "Fotos, ubicación y más" }).click();
  await formulario.waitFor();
};
const descripcion = async () => { await paso("Características"); return formulario.locator("#prod-description").inputValue(); };
for (const [name, description] of Object.entries(textos)) {
  await abrirEdicion(name);
  const visto = await descripcion();
  check(`«${name}» se edita con su propio texto`, visto === description, visto);
  await cancelar();
}
await admin.getByRole("button", { name: "Agregar propiedad" }).first().click();
await admin.locator("[data-register-option=manual]").click();
check("una propiedad nueva empieza sin texto", (await descripcion()) === "");
await cancelar();

// Mientras se guarda una propiedad nueva (con una foto lenta que al final
// falla) se intenta pasar a otra: los datos de esa otra no deben pisar la nueva.
await admin.getByRole("button", { name: "Agregar propiedad" }).first().click();
await admin.locator("[data-register-option=manual]").click();
await formulario.getByLabel("Colonia / fraccionamiento").fill("Colonia Tres");
await formulario.getByLabel("Tipo de propiedad", { exact: true }).selectOption("Casa");
await formulario.getByLabel("Precio *").fill("900000");
await paso("Características");
await formulario.locator("#prod-description").fill("Texto de Casa Tres");
await paso("Multimedia");
await formulario.locator('input[type="file"]').setInputFiles([{ name: "lenta.jpg", mimeType: "image/jpeg", buffer: await photo("#555") }]);
await formulario.getByText("lenta.jpg").waitFor();
let soltar;
const espera = new Promise((resolve) => { soltar = resolve; });
await admin.route("**/api/catalog/*/images", async (route) => {
  if (route.request().method() !== "POST") return route.fallback();
  await espera;
  return route.abort();
});
await paso("Publicación");
const subiendo = admin.waitForRequest((req) => req.url().endsWith("/images") && req.method() === "POST");
await formulario.getByRole("button", { name: "Guardar propiedad" }).click();
await subiendo;
await admin.mouse.click(5, 500);
const cerrado = await formulario.count() === 0;
check("el formulario no se cierra a medio guardar", !cerrado);
if (cerrado) await abrirEdicion("Cuarto Dos");
soltar();
await formulario.getByRole("alert").filter({ hasText: "lenta.jpg" }).waitFor();
await admin.unroute("**/api/catalog/*/images");
await paso("Publicación");
await formulario.getByRole("button", { name: "Guardar cambios" }).click();
await formulario.waitFor({ state: "hidden" });
const finales = must("lista", await owner.api("/api/catalog")).products;
for (const [name, description] of Object.entries(textos)) {
  const final = finales.find((product) => product.id === pares[name]);
  check(`«${name}» conserva su título y su texto`, final.name === name && final.description === description, final);
}
check("la nueva se guarda una vez con su propio texto", finales.filter((product) => product.description === "Texto de Casa Tres").length === 1, finales.map((product) => [product.name, product.description]));
if (SHOTS) {
  await admin.setViewportSize(phone);
  await admin.goto(`${BASE}/catalog`, { waitUntil: "networkidle" });
  await admin.getByRole("button", { name: `Ver ficha de ${titulo}` }).scrollIntoViewIfNeeded();
  await admin.screenshot({ path: `${SHOTS}/codigo-legible.png` });
}

check("sin errores de JavaScript", pageErrors.length === 0, pageErrors);
await browser.close();
console.log(failures ? `\n${failures} fallas` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

/**
 * Propiedades que manda el público: apagado por defecto, llega en borrador, solo
 * administración la ve y la publica, y nada se cruza entre negocios.
 * Base de pruebas VACÍA y ALLOW_SIGNUP=true. Solo contra localhost.
 */
import postgres from "postgres";
import sharp from "sharp";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const local = (url) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
if (!local(BASE) || !local(process.env.DATABASE_URL ?? "")) throw new Error("Solo contra localhost y una base local");
const SHOTS = process.env.SHOTS;
const PASSWORD = "clave-de-prueba-1";
let failures = 0;
const check = (name, ok, details) => {
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok || details === undefined ? "" : ` → ${JSON.stringify(details)?.slice(0, 400)}`}`);
};
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => undefined });
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const phone = { serviceWorkers: "block", baseURL: BASE, locale: "es-MX", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

async function account(email, name, signIn = false) {
  const context = await browser.newContext(phone);
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(path, { method, data, headers: { origin: BASE } });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  await call(`/api/auth/sign-${signIn ? "in" : "up"}/email`, "POST", { email, password: PASSWORD, ...(signIn ? {} : { name }) });
  if (!signIn) await call("/api/auth/organization", "POST", { name: `${name} ${Date.now().toString(36)}` });
  return { context, call };
}
const photo = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: "#88aacc" } }).jpeg().toBuffer();
const upload = { name: "casa.jpg", mimeType: "image/jpeg", buffer: photo };
const base = { kind: "Casa", operation: "Renta", price: "15000", city: "Rosarito", name: "Robot Prueba", phone: "6645550102", consent: "si" };

try {
  const owner = await account("duena@propuestas.test", "Dueña Propuestas");
  const { path } = (await owner.call("/api/catalog/landing", "PATCH", { enabled: true })).json;
  const slug = path.split("/").at(-1);
  const api = `/api/public/inventario/${slug}/propiedades`;
  const visitor = await browser.newContext(phone);
  const send = (fields, photos) => visitor.request.post(api, { multipart: { requestId: crypto.randomUUID(), ...base, ...fields, ...(photos ? { photos } : {}) } });

  const page = await visitor.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(path);
  check("apagado: la página no ofrece publicar", (await page.getByRole("link", { name: "Publicar mi propiedad" }).count()) === 0);
  check("apagado: ni la pantalla ni la ruta responden", (await visitor.request.get(`${path}/publicar`)).status() === 404 && (await send({})).status() === 404);

  // Administración lo enciende desde «Compartir inventario».
  await owner.call("/api/settings/team", "POST", { name: "Aldo Asesor", email: "asesor@propuestas.test", password: PASSWORD, role: "member" });
  const advisor = await account("asesor@propuestas.test", "Aldo", true);
  check("un asesor no lo enciende", (await advisor.call("/api/catalog/landing", "PATCH", { submissions: true })).status === 403);
  const desk = await owner.context.newPage();
  desk.on("pageerror", (error) => errors.push(error.message));
  await desk.goto("/catalog");
  await desk.locator("[data-phone-toggle]:visible").first().tap();
  await desk.getByRole("button", { name: "Compartir inventario" }).tap();
  const receive = desk.getByLabel("Recibir propiedades de otras personas");
  await receive.waitFor({ timeout: 15_000 }).catch(async () => { if (SHOTS) await desk.screenshot({ path: `${SHOTS}/propuestas-falla.png` }); throw new Error("no está el interruptor"); });
  const saved = desk.waitForResponse((res) => res.url().endsWith("/api/catalog/landing"));
  await receive.tap();
  check("se enciende desde Compartir inventario", (await (await saved).json()).submissions === true);
  if (SHOTS) await desk.screenshot({ path: `${SHOTS}/propuestas-compartir.png` });

  // Una persona la manda desde su teléfono.
  await page.goto(path);
  await page.getByRole("link", { name: "Publicar mi propiedad" }).tap();
  await page.getByRole("heading", { name: "Publica tu propiedad" }).waitFor();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Enviar propiedad" }).tap();
  await page.getByText("Elige qué propiedad es").waitFor();
  check("lo que falta se marca en su campo", (await page.locator('[aria-invalid="true"]').count()) >= 6);
  await page.getByLabel("¿Qué es?").selectOption("Casa");
  await page.getByLabel("¿Venta o renta?").selectOption("Venta");
  await page.getByLabel("Precio").fill("1200000");
  await page.getByLabel("Ciudad").fill("Tijuana");
  await page.getByLabel(/Colonia/).fill("Playas");
  await page.getByLabel(/Calle y número/).fill("Calle Secreta 45");
  await page.getByLabel(/Enlace de Google Maps/).fill("Casa https://www.google.com/maps/place/Casa/@32.5,-117.0,17z/data=!3d32.51!4d-117.02");
  await page.getByLabel(/Descripción/).fill("Casa amplia <b>cerca</b> de la playa");
  await page.getByLabel("Agregar fotos").setInputFiles([{ name: "logo.png", mimeType: "image/png", buffer: await sharp({ create: { width: 900, height: 600, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer() }, { ...upload, name: "dos.jpg" }]);
  await page.getByAltText("Foto 2").waitFor();
  await page.getByRole("button", { name: "Quitar foto 2" }).tap();
  await page.getByLabel("Nombre").fill("Sol Peña");
  await page.getByLabel("Teléfono").fill("664 555 0101");
  await page.getByLabel(/Puedo ofrecer/).tap();
  check("al corregir se quitan los avisos", (await page.locator('[aria-invalid="true"]').count()) === 0);
  check("el precio lleva comas y la pantalla cabe", (await page.getByLabel("Precio").inputValue()).startsWith("1,200,000") && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/propuestas-formulario.png`, fullPage: true });
  await page.getByRole("button", { name: "Enviar propiedad" }).tap();
  await page.getByText("Recibimos tu propiedad").waitFor();
  check("la persona ve que se recibió", true);

  const [row] = await sql`select p.id, p.estado, p.available, p.price, p.caracteristicas from catalog_product p join property_submission s on s.product_id = p.id`;
  check("queda en borrador y sin publicar", row.estado === "borrador" && row.available === false && Number(row.price) === 120000000, row);
  check("sus datos de contacto no van en la ficha", !/Sol|664/.test(JSON.stringify(row.caracteristicas)));
  check("guarda el enlace de Google Maps con su punto", row.caracteristicas._enlaceGoogleMaps?.startsWith("https://www.google.com/maps/") && row.caracteristicas.Latitud === "32.51", row.caracteristicas);
  await page.goto(path);
  check("no aparece en la página", (await page.getByText("Casa en venta").count()) === 0 && (await visitor.request.get(`${path}/${row.id}`)).status() === 404);

  // Quién la ve.
  const list = (await owner.call("/api/catalog/submissions")).json;
  check("administración la ve con su foto y su contacto", list.pending.length === 1 && list.pending[0].photos.length === 1 && list.pending[0].sender.phone === "664 555 0101", list);
  check("un asesor no la ve por ningún lado", (await advisor.call("/api/catalog/submissions")).status === 403 && !JSON.stringify((await advisor.call("/api/catalog")).json).includes(row.id) && (await advisor.call(`/api/catalog/${row.id}`)).status === 404);
  check("un asesor no la publica", [403, 404].includes((await advisor.call(`/api/catalog/submissions/${list.pending[0].id}`, "PATCH", { action: "aprobar" })).status) && [403, 404].includes((await advisor.call(`/api/catalog/${row.id}`, "PATCH", { estado: "disponible" })).status));
  let notice;
  for (let i = 0; i < 40 && !notice; i++) {
    [notice] = await sql`select n.title, n.user_id from notification n where n.title like 'Propiedad por aprobar%' or n.body like '%Casa en venta%' limit 1`.catch(() => []);
    if (!notice) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  check("administración recibe el aviso", Boolean(notice), notice);

  // Abusos.
  const requestId = crypto.randomUUID();
  await send({ requestId });
  await send({ requestId });
  check("reenviar lo mismo no la duplica", (await sql`select count(*)::int as n from property_submission where request_id = ${requestId}`)[0].n === 1);
  const before = (await sql`select count(*)::int as n from property_submission`)[0].n;
  check("a un robot se le dice que sí y no se guarda", (await send({ website: "http://spam.test" })).status() === 201 && (await sql`select count(*)::int as n from property_submission`)[0].n === before);
  const fake = await send({}, { name: "foto.jpg", mimeType: "image/jpeg", buffer: Buffer.from("<script>alert(1)</script>") });
  check("un archivo que no es foto se descarta", fake.status() === 201 && (await fake.json()).rejectedPhotos === 1);
  check("no acepta campos de más", (await send({ estado: "disponible", available: "true" })).status() === 201 && (await sql`select count(*)::int as n from catalog_product where estado = 'disponible'`)[0].n === 0);

  // Llegó con el Inventario ya abierto: la ficha se abre aunque no esté en la lista.
  const stale = await owner.context.newPage();
  stale.on("pageerror", (error) => errors.push(error.message));
  let first = true;
  await stale.route(/\/api\/catalog(\?|$)/, async (route) => {
    if (!first) return route.fallback();
    first = false;
    await route.fulfill({ json: { products: [] } });
  });
  await stale.goto("/catalog?porAprobar=1");
  const late = stale.locator("[data-submission]").filter({ hasText: "Casa en venta en Playas, Tijuana" });
  await late.waitFor();
  check("la revisión lleva a Google Maps", await late.getByRole("link", { name: "Ver en Google Maps" }).isVisible());
  const picture = await (await stale.request.get(list.pending[0].photos[0])).body();
  check("un logo sin fondo queda sobre blanco", (await sharp(picture).resize(1, 1).removeAlpha().raw().toBuffer())[0] > 240);
  await late.getByRole("button", { name: "Ver o corregir" }).tap();
  await stale.getByText("Ficha de propiedad").or(stale.getByText("Características adicionales")).first().waitFor({ state: "attached" });
  await stale.waitForTimeout(800);
  check("«Ver o corregir» abre la ficha", (await stale.getByText("No pudimos mostrar esta página").count()) === 0 && await stale.getByText("Características adicionales").isVisible());
  if (SHOTS) await stale.screenshot({ path: `${SHOTS}/propuestas-ficha.png` });
  await stale.close();

  // Administración revisa.
  await desk.goto("/catalog?porAprobar=1");
  const card = desk.locator("[data-submission]").filter({ hasText: "Casa en venta en Playas, Tijuana" });
  await card.waitFor();
  check("el aviso abre la revisión y cabe", await desk.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  check("el texto se muestra como texto", (await card.innerText()).includes("<b>cerca</b>"));
  await desk.waitForTimeout(500);
  if (SHOTS) await desk.screenshot({ path: `${SHOTS}/propuestas-revision.png` });
  await card.getByRole("button", { name: "Publicar" }).tap();
  await card.waitFor({ state: "detached" });
  await page.goto(path);
  check("aprobada sí aparece en la página, sin la calle ni el contacto", (await page.getByText("Casa en venta en Playas, Tijuana").count()) === 1 && !/Secreta|Sol Peña|0101/.test(await (await visitor.request.get(`${path}/${row.id}`)).text()));
  check("ya la ven los asesores", JSON.stringify((await advisor.call("/api/catalog")).json).includes(row.id));
  const [other] = (await owner.call("/api/catalog/submissions")).json.pending;
  check("rechazar la borra con sus datos", (await owner.call(`/api/catalog/submissions/${other.id}`, "PATCH", { action: "rechazar" })).status === 200 && (await sql`select count(*)::int as n from property_submission where id = ${other.id}`)[0].n === 0);
  check("y no se revisa dos veces", (await owner.call(`/api/catalog/submissions/${other.id}`, "PATCH", { action: "aprobar" })).status === 409);

  const stranger = await account("otro@propuestas.test", "Otro Negocio");
  const [mine] = (await owner.call("/api/catalog/submissions")).json.pending;
  check("otro negocio no las ve ni las toca", (await stranger.call("/api/catalog/submissions")).json?.pending?.length === 0 && (await stranger.call(`/api/catalog/submissions/${mine.id}`, "PATCH", { action: "aprobar" })).status === 409);
  // ── Quiero ser asesor ──
  await page.goto(path);
  check("apagado: no ofrece ser asesor", (await page.getByRole("link", { name: "Quiero ser asesor" }).count()) === 0 && (await visitor.request.get(`${path}/ser-asesor`)).status() === 404);
  await desk.goto("/catalog");
  await desk.locator("[data-phone-toggle]:visible").first().tap();
  await desk.getByRole("button", { name: "Compartir inventario" }).tap();
  const recruits = desk.waitForResponse((res) => res.url().endsWith("/api/catalog/landing"));
  await desk.getByLabel("Recibir a quien quiera ser asesor").tap();
  check("administración lo enciende con un interruptor", (await (await recruits).json()).recruits === true);
  if (SHOTS) await desk.screenshot({ path: `${SHOTS}/asesores-compartir.png` });
  await page.goto(path);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asesores-pagina.png` });
  await page.getByRole("link", { name: "Quiero ser asesor" }).tap();
  await page.getByRole("heading", { name: "Quiero ser asesor" }).waitFor();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Enviar solicitud" }).tap();
  await page.getByText("Escribe tu nombre").waitFor();
  check("dice qué falta, junto a cada dato", await page.getByText("Revisa tu correo").isVisible() && await page.getByText("Falta tu autorización").isVisible());
  await page.getByLabel("Nombre").fill("Nora Nueva");
  await page.getByLabel("Teléfono o WhatsApp").fill("664 555 0177");
  await page.getByLabel("Correo").fill("Nora@propuestas.test");
  await page.getByLabel("Zona", { exact: true }).fill("Playas");
  await page.getByLabel("Experiencia", { exact: true }).selectOption("De 1 a 3 años");
  await page.getByLabel("Cuéntanos de ti").fill("<b>Vendo</b> terrenos");
  await page.getByText("Autorizo a").tap();
  check("la página cabe a lo ancho", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asesores-formulario.png`, fullPage: true });
  await page.getByRole("button", { name: "Enviar solicitud" }).tap();
  await page.getByText("Recibimos tu solicitud").waitFor();
  const [asked] = await sql`select id, organization_id, email from advisor_application where name = 'Nora Nueva'`;
  check("queda guardada y no crea ninguna cuenta", asked?.email === "nora@propuestas.test" && (await sql`select count(*)::int as n from "user" where email = 'nora@propuestas.test'`)[0].n === 0, asked);
  check("solo administración las ve", (await advisor.call("/api/settings/team/solicitudes")).status === 403 && (await stranger.call("/api/settings/team/solicitudes")).json.applications.length === 0);
  check("otro negocio no la descarta", (await stranger.call(`/api/settings/team/solicitudes/${asked.id}`, "DELETE")).status === 404);
  await desk.goto("/settings/roles");
  const box = desk.locator("[data-advisor-applications]");
  await box.getByText("Nora Nueva").waitFor();
  check("lo escrito se muestra como texto", (await box.innerText()).includes("<b>Vendo</b> terrenos"));
  if (SHOTS) await box.screenshot({ path: `${SHOTS}/asesores-solicitud.png` });
  await box.getByRole("button", { name: "Agregar al equipo" }).tap();
  check("llena el alta con sus datos", (await desk.getByLabel("Nombre", { exact: true }).inputValue()) === "Nora Nueva" && (await desk.locator("#team-email").inputValue()) === "nora@propuestas.test");
  await desk.getByRole("button", { name: "Agregar persona" }).tap();
  await desk.getByText("Cuenta creada").waitFor();
  await box.waitFor({ state: "detached" });
  check("al crear la cuenta la solicitud queda aceptada", (await sql`select status from advisor_application where id = ${asked.id}`)[0].status === "aceptada");
  await sql`delete from rate_limit_bucket`;
  let limited = 0;
  for (let i = 0; i < 45; i++) if ((await send({ website: "x" })).status() === 429) limited++;
  check("hay un tope por hora", limited > 0, limited);
  check("sin errores de JavaScript", errors.length === 0, errors);
} catch (error) {
  check("la prueba terminó", false, String(error?.stack ?? error));
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

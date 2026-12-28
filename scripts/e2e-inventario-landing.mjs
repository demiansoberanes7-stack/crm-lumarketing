/**
 * E2E de la landing pública del inventario: apagada responde 404, se activa y
 * se copia desde Inventario, solo enseña lo de su negocio y ningún dato interno.
 * Guion: tests/e2e/us-inventario-landing.md.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true.
 * SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-inventario-landing solo puede ejecutarse contra localhost");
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
async function session(viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  context.setDefaultTimeout(20_000);
  await context.route("**/api/events*", (route) => route.abort());
  const api = async (path, method = "GET", data, multipart) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}), ...(multipart ? { multipart } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  return { context, api };
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};
async function business(name) {
  const who = await session();
  must("alta", await who.api("/api/auth/sign-up/email", "POST", { email: `${name}-${run}@e2e.test`, password: PASSWORD, name }));
  must("negocio", await who.api("/api/auth/organization", "POST", { name: `${name} ${run}` }));
  return who;
}
// El primer negocio de una base nueva nace como «principal»; se usa uno normal.
await business("Primero");
const [norte, sur] = [await business("Norte"), await business("Sur")];
const visit = await session();
const web = await visit.context.newPage();
const errors = [];
web.on("pageerror", (error) => errors.push(`${web.url()}: ${error.message}`));
const shot = async (page, name, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };

const draw = async (color, width, height, label) => Buffer.from(await web.evaluate(([fill, w, h, text]) => {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const context = canvas.getContext("2d");
  context.fillStyle = fill; context.fillRect(0, 0, w, h);
  context.fillStyle = "#fff"; context.font = `bold ${h / 5}px sans-serif`; context.fillText(text, w * 0.08, h * 0.6);
  return canvas.toDataURL("image/jpeg").split(",")[1];
}, [color, width, height, label]), "base64");

must("logo", await norte.api("/api/settings/business/logo", "POST", null, { file: { name: "logo.jpg", mimeType: "image/jpeg", buffer: await draw("#0f4c5c", 600, 200, "NORTE") } }));
const SECRETS = ["Propietaria Secreta", "Asesora Interna", "acepta menos dinero", "Calle Reservada", "4521", "maps.app.goo.gl", "32.501476"];
const casa = (extra = {}) => ({
  name: "Casa en Camino Verde", tipo: "inmueble", estado: "disponible", description: "Casa de dos plantas.\nCerca de escuelas.",
  price: 170_000_000, currency: "MXN", commissionRateBps: 400,
  caracteristicas: {
    Operación: "Venta", Subtipo: "Casa", Recámaras: "3", Baños: "1.5", Autos: "2", "Superficie de construcción": "140",
    Colonia: "Camino Verde", Ciudad: "Tijuana", Calle: "Calle Reservada", "Número exterior": "4521", Financiamiento: "Infonavit, Contado",
    Propietario: "Propietaria Secreta", Asesor: "Asesora Interna", "Observaciones internas": "acepta menos dinero",
    _enlaceGoogleMaps: "https://maps.app.goo.gl/x", Latitud: "32.501476",
  },
  ...extra,
});
const add = async (who, data) => must(data.name, await who.api("/api/catalog", "POST", data)).product.id;
const casaId = await add(norte, casa());
for (const [color, label] of [["#b5651d", "Fachada"], ["#4a6fa5", "Sala"]]) {
  must("foto", await norte.api(`/api/catalog/${casaId}/images`, "POST", null, { file: { name: `${label}.jpg`, mimeType: "image/jpeg", buffer: await draw(color, 1200, 800, label) } }));
}
await add(norte, casa({ name: "Departamento reservado", estado: "reservado", price: 0 }));
const vendidaId = await add(norte, casa({ name: "Casa ya vendida", estado: "vendido" }));
await add(norte, casa({ name: "Borrador sin terminar", estado: "borrador" }));
for (let i = 1; i <= 24; i += 1) await add(norte, casa({ name: `Terreno ${i}`, caracteristicas: { Operación: "Venta", Subtipo: "Terreno", Ciudad: "Ensenada" } }));
const surId = await add(sur, casa({ name: "Propiedad del Sur" }));

// ── Apagada hasta que administración la activa ──
const crm = await norte.context.newPage();
await crm.goto(`${BASE}/catalog`);
await crm.getByRole("button", { name: "Compartir inventario" }).click();
const dialog = crm.getByRole("dialog", { name: "Compartir inventario" });
const link = dialog.getByLabel("Enlace del inventario");
await dialog.getByRole("button", { name: "Activar página" }).click();
const own = await link.inputValue();
const landingPath = (await norte.api("/api/catalog/landing", "PATCH", { enabled: true })).json.path;
// El enlace general, sin asesor.
const url = new URL(landingPath, own).href;
check("activar da el enlace del negocio con la clave de quien lo comparte", /^\/inventario\/[\w-]+$/.test(landingPath) && /^\/inventario\/[a-z0-9-]+$/.test(new URL(own).pathname) && new URL(own).search === "", own);
await dialog.getByRole("button", { name: "Apagar página" }).click();
await dialog.getByRole("button", { name: "Activar página" }).waitFor();
check("apagada responde 404", (await web.goto(url)).status() === 404);
await dialog.getByRole("button", { name: "Activar página" }).click();
await link.waitFor();
await norte.context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
await dialog.getByRole("button", { name: "Copiar enlace" }).click();
await dialog.getByRole("button", { name: "Enlace copiado" }).waitFor();
check("copia el enlace", (await crm.evaluate(() => navigator.clipboard.readText())) === own);
await shot(crm, "compartir");

// ── Lo que ve una visita sin cuenta ──
const res = await web.goto(url);
check("la visita abre la página sin iniciar sesión", res.status() === 200);
const logo = web.getByRole("img", { name: `Norte ${run}` });
check("se ve el logo cargado", await logo.evaluate((img) => img.complete && img.naturalWidth > 0));
const logoFile = await visit.context.request.get(`${BASE}/api/public${landingPath}/logo`, { maxRedirects: 0 });
check("el logo sale recortado y ligero", logoFile.status() === 200 && logoFile.headers()["content-type"] === "image/webp", logoFile.status());
check("título propio, sin el nombre del CRM", (await web.title()) === `Norte ${run} | Inventario`, await web.title());
check("cuenta solo lo disponible", await web.getByText("26 resultados").isVisible());
check("24 por página", (await web.locator("main li").count()) === 24);
await web.getByRole("link", { name: "Siguiente" }).click();
await web.getByText("Página 2 de 2").waitFor();
check("la segunda página trae el resto", (await web.locator("main li").count()) === 2);
const card = web.locator("main li").getByRole("link", { name: /Casa en Camino Verde/ }).filter({ hasNotText: "Preguntar" });
check("precio con formato", (await card.innerText()).includes("$1,700,000.00"), await card.innerText());
check("sin precio no dice cero", (await web.locator("main li").getByRole("link", { name: /Departamento reservado/ }).filter({ hasNotText: "Preguntar" }).innerText()).includes("Precio a consultar"));
await web.getByRole("searchbox").fill("camino tijuana");
await web.getByRole("button", { name: "Buscar" }).click();
await web.getByText("2 resultados").waitFor();
check("busca por zona", await card.isVisible());
await shot(web, "landing-escritorio");
await web.goto(`${url}?q=vendida`);
check("lo vendido no aparece ni buscándolo", await web.getByText("No hay resultados para «vendida».").isVisible());

await web.goto(`${url}?q=camino`);
await card.click();
await web.getByRole("heading", { level: 1, name: "Casa en Camino Verde" }).waitFor();
check("la ficha trae todas las fotos", (await web.getByRole("group", { name: "Fotos (2)" }).getByRole("img").count()) === 2);
check("la ficha trae sus datos", await web.getByText("Infonavit, Contado").isVisible() && await web.getByText("140 m²").isVisible());
await shot(web, "ficha-escritorio");

// ── WhatsApp: sin número no hay botón; con número, cada propiedad lleva el suyo ──
const whats = web.getByRole("link", { name: /Preguntar por WhatsApp/ });
check("sin número no hay botón de WhatsApp", (await whats.count()) === 0);
await dialog.getByLabel("WhatsApp general").fill("12345");
await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
await dialog.getByText("Escribe el número con 10 dígitos").waitFor();
check("un número incompleto no se guarda", (await web.reload()) && (await whats.count()) === 0);
await dialog.getByLabel("WhatsApp general").fill("664 555 0140");
await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
await dialog.getByRole("link", { name: "Probar el número" }).waitFor();
check("el número queda con lada de país", (await dialog.getByLabel("WhatsApp general").inputValue()) === "+526645550140");
await shot(crm, "compartir-whatsapp");
await web.reload();
const chat = new URL(await whats.getAttribute("href"));
check("la ficha abre el chat y dice qué propiedad es", chat.origin + chat.pathname === "https://wa.me/526645550140" && chat.searchParams.get("text").includes("Casa en Camino Verde") && /\n\S+\/casa-en-camino-verde[\w-]*$/.test(chat.searchParams.get("text")) && !chat.searchParams.get("text").includes(casaId) && !/LMK|\(/.test(chat.searchParams.get("text")), chat.href);
const shared = await visit.context.request.get(chat.searchParams.get("text").split("\n")[1]);
const picture = (await shared.text()).match(/property="og:image" content="([^"]+)"/)?.[1];
const photo = picture && await visit.context.request.get(new URL(new URL(picture).pathname, BASE).href);
check("al compartir la ficha sale su foto, ligera", photo?.status() === 200 && photo.headers()["content-type"] === "image/jpeg" && (await photo.body()).length < 300_000, [picture, photo?.status()]);
await web.goto(`${url}?q=camino`);
check("cada tarjeta tiene su botón", (await whats.count()) === 2 && (await whats.count()) === (await web.locator("main li").count()));
await shot(web, "landing-whatsapp");
await card.click();
await web.getByRole("heading", { level: 1, name: "Casa en Camino Verde" }).waitFor();
check("tocar la tarjeta sigue abriendo la ficha", true);

// ── Nada interno, ni en el HTML ni en los datos de la página ──
const htmls = [];
for (const path of ["", "?p=2", "?q=camino", `/${casaId}`]) {
  for (const headers of [{}, { rsc: "1" }]) htmls.push(await (await visit.context.request.get(url + path, { headers })).text());
}
const leaked = SECRETS.filter((secret) => htmls.some((html) => html.includes(secret)));
check("no se filtra ningún dato interno", leaked.length === 0, leaked);
check("no aparece inventario de otro negocio", !htmls.some((html) => html.includes("Propiedad del Sur")));
for (const [name, path] of [["lo vendido", `${landingPath}/${vendidaId}`], ["una ficha de otro negocio", `${landingPath}/${surId}`], ["otro negocio sin activar", `/inventario/sur-${run}`], ["un negocio que no existe", "/inventario/no-existe"]]) {
  check(`${name} responde 404`, (await web.goto(BASE + path)).status() === 404);
}

// ── Permisos ──
check("sin sesión no se puede activar", (await visit.api("/api/catalog/landing", "PATCH", { enabled: true })).status === 401);
must("asesor", await norte.api("/api/settings/team", "POST", { name: "Maria", email: `maria-${run}@e2e.test`, password: PASSWORD, role: "member" }));
const maria = await session();
must("entra", await maria.api("/api/auth/sign-in/email", "POST", { email: `maria-${run}@e2e.test`, password: PASSWORD }));
check("un asesor no cambia el WhatsApp", (await maria.api("/api/catalog/landing", "PATCH", { whatsapp: "6640000000" })).status === 403);
check("un asesor no la puede apagar", (await maria.api("/api/catalog/landing", "PATCH", { enabled: false })).status === 403);
const mariaPage = await maria.context.newPage();
await mariaPage.goto(`${BASE}/catalog`);
await mariaPage.getByRole("button", { name: "Compartir inventario" }).click();
check("un asesor sí puede compartir el enlace", await mariaPage.getByRole("button", { name: "Copiar enlace" }).isVisible() && await mariaPage.getByRole("button", { name: "Apagar página" }).count() === 0);

// ── Cada quien con su número y sus métricas ──
const phoneOf = async (page) => new URL(await page.getByRole("link", { name: /Preguntar por WhatsApp/ }).first().getAttribute("href")).pathname.slice(1);
const mariaDialog = mariaPage.getByRole("dialog", { name: "Compartir inventario" });
const mariaUrl = await mariaDialog.getByLabel("Enlace del inventario").inputValue();
check("la asesora tiene su propio enlace", /^\/inventario\/maria[\w-]*$/.test(new URL(mariaUrl).pathname) && new URL(mariaUrl).search === "" && mariaUrl !== own);
await web.goto(mariaUrl);
check("sin número propio, escriben al general", (await phoneOf(web)) === "526645550140", await phoneOf(web));
await mariaDialog.getByLabel("Tu WhatsApp").fill("664 555 0199");
await mariaDialog.getByRole("button", { name: "Guardar mío" }).click();
await mariaDialog.getByRole("button", { name: "Usar el número general" }).waitFor();
await shot(mariaPage, "compartir-asesora");
await web.goto(mariaUrl);
check("su enlace abre su número", (await phoneOf(web)) === "526645550199", await phoneOf(web));
await web.goto(url);
check("el enlace general sigue con el del negocio", (await phoneOf(web)) === "526645550140");
await web.goto(own);
check("y el del dueño con el del negocio mientras no guarde el suyo", (await phoneOf(web)) === "526645550140");
await web.goto(`${url}?a=zzzzzzzzzz`);
check("una clave inventada se ignora", (await phoneOf(web)) === "526645550140" && !(await web.content()).includes("zzzzzzzzzz\""));

// ── «Sitio web» de la ficha: el enlace de esa propiedad con el número de su asesor ──
const members = (await norte.api("/api/members")).json.members;
const [mariaUser, ownerUser] = ["Maria", "Norte"].map((name) => members.find((item) => item.name === name).userId);
const pageOf = async (who, id) => (await who.api("/api/catalog?limit=500")).json.products.find((item) => item.id === id)?.webPage;
must("asignar", await norte.api(`/api/catalog/${casaId}`, "PATCH", { assignedUserId: mariaUser }));
const ficha = await norte.context.newPage();
await ficha.goto(`${BASE}/catalog?q=camino`);
await ficha.getByText("Casa en Camino Verde").first().click();
const site = ficha.locator('[data-inline-field="Sitio web"]');
const open = site.getByRole("link", { name: "Abrir" });
await open.waitFor();
const auto = await open.getAttribute("href");
check("«Sitio web» trae solo el enlace de la propiedad", new URL(auto).pathname.startsWith("/inventario/casa-en-camino-verde") && !new URL(auto).search, auto);
await site.getByRole("button", { name: "Copiar" }).click();
await site.getByRole("button", { name: "Copiado" }).waitFor();
check("se copia desde la ficha", (await ficha.evaluate(() => navigator.clipboard.readText())) === auto);
await site.scrollIntoViewIfNeeded();
await shot(ficha, "ficha-sitio-web");
await web.goto(auto);
check("ese enlace abre la propiedad con el número de su asesora", await web.getByRole("heading", { level: 1, name: "Casa en Camino Verde" }).isVisible() && (await phoneOf(web)) === "526645550199");
const sharedLink = async (page) => new URL(await page.getByRole("link", { name: /Preguntar por WhatsApp/ }).first().getAttribute("href")).searchParams.get("text").split("\n")[1];
check("el mensaje y la vista previa llevan ese mismo enlace", (await sharedLink(web)) === auto && (await web.locator('meta[property="og:url"]').getAttribute("content")) === auto, await sharedLink(web));
const bare = new URL(auto).pathname.replace("/inventario", "");
await web.goto(BASE + bare);
check("la dirección sin módulo que ya se compartió abre el número de su asesora", (await phoneOf(web)) === "526645550199");
await web.goto(`${url}/${casaId}`);
check("el enlace largo general conserva el número del negocio y comparte el corto", (await phoneOf(web)) === "526645550140" && (await sharedLink(web)) === auto);
for (const path of [new URL(mariaUrl).pathname, new URL(mariaUrl).pathname.replace("/inventario", "")]) {
  await web.goto(`${BASE}${path}?q=camino`);
  check(`el catálogo de la asesora abre en ${path.replace(/maria.*/, "maria")}`, (await phoneOf(web)) === "526645550199");
}
await ficha.getByLabel("Asesor asignado").selectOption(ownerUser);
await ficha.getByText("El asesor no ha guardado su WhatsApp").waitFor();
await web.goto(auto);
check("al cambiar de asesor el enlace es el mismo y cambia a quién le escriben", (await open.getAttribute("href")) === auto && (await phoneOf(web)) === "526645550140", await phoneOf(web));
await site.getByRole("button", { name: /Editar$/ }).click();
await site.getByRole("textbox").fill("https://otra.example.test/casa");
await site.getByRole("textbox").press("Enter");
await ficha.getByText("Escrito a mano.").waitFor();
check("lo escrito a mano manda y no se pierde", (await open.getAttribute("href")) === "https://otra.example.test/casa");
await site.getByRole("button", { name: /Editar$/ }).click();
await site.getByRole("textbox").fill("");
await site.getByRole("textbox").press("Enter");
await ficha.getByText("Escrito a mano.").waitFor({ state: "detached" });
check("al borrarlo vuelve el automático", new URL(await open.getAttribute("href")).pathname === new URL(auto).pathname);
must("sin asesor", await norte.api(`/api/catalog/${casaId}`, "PATCH", { assignedUserId: null }));
const [forOwner, forMaria] = [await pageOf(norte, casaId), await pageOf(maria, casaId)];
check("sin asesor: administración ve el general y cada asesor el suyo", forOwner.url === auto && forMaria.url.startsWith(`${auto}?a=`), [forOwner, forMaria]);
await web.goto(forMaria.url);
check("sin asesor, el de la asesora abre su número y al reenviarse lo conserva", (await phoneOf(web)) === "526645550199" && (await sharedLink(web)) === forMaria.url, await sharedLink(web));
const intruso = await session();
must("alta", await intruso.api("/api/auth/sign-up/email", "POST", { email: `intruso-${run}@e2e.test`, password: PASSWORD, name: "Intruso" }));
must("negocio", await intruso.api("/api/auth/organization", "POST", { name: new URL(mariaUrl).pathname.split("/").pop() }));
const suyo = must("activar", await intruso.api("/api/catalog/landing", "PATCH", { enabled: true }));
await web.goto(mariaUrl);
check("un negocio nuevo no se queda con el enlace de un asesor", suyo.path !== new URL(mariaUrl).pathname && (await phoneOf(web)) === "526645550199", suyo.path);
check("lo vendido no tiene enlace", (await pageOf(norte, vendidaId)).url === null);
check("con la página apagada tampoco", (await pageOf(sur, surId)).url === null);
const phoneFicha = await session({ width: 390, height: 844 });
must("entra", await phoneFicha.api("/api/auth/sign-in/email", "POST", { email: `maria-${run}@e2e.test`, password: PASSWORD }));
const small = await phoneFicha.context.newPage();
await small.goto(`${BASE}/catalog?q=camino`);
await small.getByText("Casa en Camino Verde").first().click();
const smallSite = small.locator('[data-inline-field="Sitio web"]');
await smallSite.getByRole("link", { name: "Abrir" }).waitFor();
check("el asesor ve su enlace, sin poder cambiarlo", (await smallSite.getByRole("link", { name: "Abrir" }).getAttribute("href")) === forMaria.url && (await smallSite.getByRole("button", { name: /Editar$/ }).count()) === 0);
const wide = await smallSite.evaluate((el) => el.scrollWidth - el.clientWidth);
check("el enlace no se sale de la ficha en el celular", wide <= 0, wide);
await smallSite.evaluate((el) => el.scrollIntoView({ block: "center" }));
await shot(small, "ficha-sitio-web-celular");

check("nadie cambia el número de otra persona", (await maria.api("/api/catalog/landing/mio", "PATCH", { whatsapp: "6641112222", userId: "otro" })).status === 422);
check("sin sesión no se guarda un número", (await visit.api("/api/catalog/landing/mio", "PATCH", { whatsapp: "6641112222" })).status === 401);

const visitor = await session({ width: 390, height: 844 });
await visitor.context.addInitScript(() => { Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone)" }); });
await visitor.context.setExtraHTTPHeaders({ "user-agent": "Mozilla/5.0 (iPhone)" });
const metric = async (who, query = "") => (await who.api(`/api/dashboard/catalogo?period=7d${query}`)).json;
const mariaId = (await maria.api("/api/dashboard?period=7d")).json.scope.advisorId;
const base = await metric(norte), baseMaria = await metric(maria);
const seen = await visitor.context.newPage();
await seen.goto(`${mariaUrl}?q=camino`);
await seen.locator("main li").getByRole("link", { name: /Casa en Camino Verde/ }).first().click();
await seen.getByRole("heading", { level: 1, name: "Casa en Camino Verde" }).waitFor();
check("al navegar se conserva el enlace de la asesora", /^[a-z0-9]{10}$/.test(new URL(seen.url()).searchParams.get("a") ?? "") && await phoneOf(seen) === "526645550199", seen.url());
for (let i = 0; i < 4; i++) { await seen.mouse.wheel(0, 80); await seen.waitForTimeout(900); }
await seen.evaluate(() => document.querySelector("a[data-whatsapp]").addEventListener("click", (event) => event.preventDefault()));
await seen.getByRole("link", { name: /Preguntar por WhatsApp/ }).click();
await seen.getByRole("link", { name: "← Ver todo el inventario" }).click();
await seen.locator("main li").first().waitFor();
let now;
for (let i = 0; i < 20; i++) { now = await metric(maria); if (now.totals.averageSeconds > 0 && now.totals.visits >= baseMaria.totals.visits + 3) break; await seen.waitForTimeout(500); }
check("cuenta visitas, ficha abierta, lectura y clic", now.totals.visits === baseMaria.totals.visits + 3 && now.totals.opened === baseMaria.totals.opened + 1 && now.totals.whatsapp === baseMaria.totals.whatsapp + 1 && now.totals.averageSeconds > 0, now.totals);
check("dice qué propiedad fue", now.products[0]?.name === "Casa en Camino Verde" && now.products[0].whatsapp === 1, now.products);
const all = await metric(norte), only = await metric(norte, `&asesor=${mariaId}`);
check("«todos» suma y el filtro por asesora da lo mismo que ve ella", all.totals.visits === base.totals.visits + 3 && JSON.stringify(only.totals) === JSON.stringify(now.totals), [all.totals, only.totals]);
check("el comparativo trae a la asesora", all.advisors.some((item) => item.name === "Maria" && item.whatsapp === 1), all.advisors);
check("la asesora no ve lo de los demás", (await maria.api("/api/dashboard/catalogo?period=7d&asesor=otro")).status === 403 && now.advisors.length === 0);
check("otro negocio no ve nada de esto", (await metric(sur)).totals.visits === 0);
const ownTeam = await metric(norte);
await crm.evaluate(async (path) => { await fetch(`/api/public${path}/visita`, { method: "POST", body: JSON.stringify({ kind: "vista" }) }); }, landingPath);
check("las visitas del propio equipo no cuentan", (await metric(norte)).totals.visits === ownTeam.totals.visits);
const hit = (body) => visitor.context.request.post(`${BASE}/api/public${landingPath}/visita`, { data: body });
await hit({ kind: "vista", product: surId }); await hit({ kind: "vista", product: vendidaId }); await hit({ kind: "lectura", product: casaId, seconds: 999999 }); await hit("no es json");
check("no cuenta lo de otro negocio, lo vendido ni datos raros", JSON.stringify((await metric(norte)).totals) === JSON.stringify(ownTeam.totals));
await crm.goto(`${BASE}/dashboard`);
await crm.locator("[data-landing-metrics]").getByText("Propiedades más vistas").waitFor();
if (process.env.SHOTS) await crm.locator("[data-landing-metrics]").screenshot({ path: `${process.env.SHOTS}/catalogo-dashboard.png` });
await crm.goto(`${BASE}/catalog`);
await crm.getByRole("button", { name: "Compartir inventario" }).click();

// ── Celular ──
const phone = await session({ width: 390, height: 844 });
const mobile = await phone.context.newPage();
for (const [name, path] of [["landing-celular", "?p=2"], ["ficha-celular", `/${casaId}`]]) {
  await mobile.goto(url + path);
  const extra = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${name} no se sale de la pantalla`, extra <= 0, extra);
  await shot(mobile, name);
}

// ── Quitar el botón y apagar ──
await dialog.getByRole("button", { name: "Quitar el botón" }).click();
await dialog.getByRole("link", { name: "Probar el número" }).waitFor({ state: "detached" });
await web.goto(url);
check("se puede quitar el botón", (await whats.count()) === 0);
await dialog.getByRole("button", { name: "Apagar página" }).click();
await dialog.getByRole("button", { name: "Activar página" }).waitFor();
check("al apagarla deja de verse", (await web.goto(url)).status() === 404);
check("sin errores en la página", errors.length === 0, errors);

await browser.close();
console.log(failures ? `\n${failures} fallos` : "\nTodo en orden");
process.exit(failures ? 1 : 0);

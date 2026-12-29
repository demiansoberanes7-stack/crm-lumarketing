/**
 * E2E de los volantes: el editor de una propiedad (datos, fotos y asesor
 * automáticos, plantillas, guardado y PDF) y la sección Volantes de diseño libre.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true. SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium, devices } from "playwright";
import sharp from "sharp";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-volantes solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const emailOf = (name) => `${name}-${run}@e2e.test`;

function browserSession() {
  const jar = new Map();
  const call = async (path, method = "GET", data) => {
    const form = data instanceof FormData;
    const res = await fetch(BASE + path, {
      method,
      headers: { origin: BASE, cookie: [...jar].map(([key, value]) => `${key}=${value}`).join("; "), ...(form ? {} : { "content-type": "application/json" }) },
      body: data === undefined ? undefined : form ? data : JSON.stringify(data),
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
const image = (color, width = 900, height = 700) => sharp({ create: { width, height, channels: 3, background: color } }).jpeg().toBuffer();

const owner = browserSession();
must("alta", await owner("/api/auth/sign-up/email", "POST", { email: emailOf("duena"), password: PASSWORD, name: "Dueña" }));
must("negocio", await owner("/api/auth/organization", "POST", { name: `ARVEO ${run}` }));
for (const name of ["ana", "beto"]) must(name, await owner("/api/settings/team", "POST", { name: name === "ana" ? "Ana Ruiz" : "Beto Díaz", email: emailOf(name), password: PASSWORD, role: "member" }));
const members = must("miembros", await owner("/api/members")).members;
const userId = (name) => members.find((member) => member.email === emailOf(name)).userId;
const beto = browserSession();
must("beto", await beto("/api/auth/sign-in/email", "POST", { email: emailOf("beto"), password: PASSWORD }));
const casa = must("casa", await owner("/api/catalog", "POST", {
  name: "Casa en venta | Villa del Sol", tipo: "inmueble", price: 170_000_000, assignedUserId: userId("ana"), shortDescription: "Zona tranquila con acceso rápido a vialidades, comercios y transporte.",
  caracteristicas: { Operación: "Venta", Ubicación: "Villa del Sol 1, Tijuana", Financiamiento: "Infonavit", "Superficie de terreno": "90", "Superficie de construcción": "75", Recámaras: "2", Baños: "1", Autos: "2", Niveles: "1", Amenidades: "Cochera techada, Cerca de escuelas, Vigilancia", "Observaciones internas": "Secreto" },
})).product.id;
for (const color of ["#5b8def", "#e08e45", "#4caf7a"]) {
  const form = new FormData();
  form.set("file", new File([await image(color)], "foto.jpg", { type: "image/jpeg" }));
  must("foto", await owner(`/api/catalog/${casa}/images`, "POST", form));
}

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const cookies = [...owner.jar].map(([name, value]) => ({ name, value, url: BASE }));
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, deviceScaleFactor: SHOTS ? 2 : 1 });
await context.addCookies(cookies);
const page = await context.newPage();
page.setDefaultTimeout(20_000);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
const shot = async (name, target = page) => { if (SHOTS) await target.screenshot({ path: `${SHOTS}/${name}.png` }); };
const preview = (target = page) => target.getByRole("dialog").locator("[data-flyer-preview]");
const openProperty = async (target = page) => {
  await target.goto(`${BASE}/catalog`);
  await target.getByRole("button", { name: /elegir archivo/ }).first().click();
  await target.getByRole("menuitem", { name: "Volante publicitario" }).click();
  await target.locator("#flyer-tag").waitFor();
};
const download = async (name) => {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar PDF" }).click()]);
  const bytes = readFileSync(await file.path());
  if (SHOTS) writeFileSync(`${SHOTS}/${name}.pdf`, bytes);
  return bytes;
};

/** Pasa por los tres diseños: el contenido se conserva y cada uno descarga su PDF. */
const tryLayouts = async (name, parts) => {
  const seen = new Set();
  for (const layout of ["portada", "lateral", "clasico"]) {
    await page.locator(`[data-flyer-layout="${layout}"]`).click();
    const drawn = await preview().innerHTML();
    seen.add(drawn);
    const content = (await preview().textContent()).toUpperCase();
    check(`${name}: el diseño ${layout} conserva lo escrito`, parts.every((part) => content.includes(part)), content);
    await shot(`${name}-${layout}`);
    const bytes = await download(`${name}-${layout}`);
    check(`${name}: el diseño ${layout} descarga su PDF`, bytes.subarray(0, 5).toString() === "%PDF-");
    await page.getByText(/PDF descargado/).waitFor();
  }
  check(`${name}: los tres diseños son distintos`, seen.size === 3);
};

// ── Volante de una propiedad ──
await openProperty();
let text = await preview().textContent();
check("se llena con los datos de la propiedad", ["CASA EN VENTA", "VILLA DEL SOL 1, TIJUANA", "$1,700,000.00", "90 m²", "ACEPTA INFONAVIT", "Ana Ruiz"].every((part) => text.includes(part)), text);
check("no imprime notas internas", !text.includes("Secreto"));
check("toma tres fotos de la propiedad en los cuatro volantes", await preview().locator("image").count() === 12);
await page.locator("#flyer-advisor").selectOption(userId("beto"));
text = await preview().textContent();
check("al elegir asesor carga sus datos", (text.match(/Beto Díaz/g) ?? []).length === 4 && text.includes(emailOf("beto")) && !text.includes("Ana Ruiz"), text);
await page.locator("#flyer-title").fill("Gran oportunidad");
await page.locator("#flyer-c1").fill("#7a1f3d");
check("los cambios se ven al instante en los cuatro", ((await preview().textContent()).match(/GRAN OPORTUNIDAD/g) ?? []).length === 4);
await page.getByRole("button", { name: "Guardar como nueva" }).click();
await page.locator("#flyer-template-name").fill("Vino");
await page.getByRole("button", { name: "Guardar", exact: true }).first().click();
await page.getByText("Plantilla «Vino» guardada.").waitFor();
await shot("propiedad-editor");
const propertyPdf = await download("propiedad");
check("descarga un PDF", propertyPdf.subarray(0, 5).toString() === "%PDF-");
await page.getByText(/PDF descargado/).waitFor();
await tryLayouts("propiedad", ["GRAN OPORTUNIDAD", "$1,700,000.00", "BETO DÍAZ", "COCHERA TECHADA"]);
await page.locator('[data-flyer-layout="portada"]').click();
await page.getByRole("button", { name: "Guardar", exact: true }).click();
await page.getByText("Volante guardado en la propiedad.").waitFor();
await openProperty();
check("el diseño elegido queda guardado en la propiedad", await page.locator('[data-flyer-layout="portada"]').getAttribute("aria-pressed") === "true");
text = await preview().textContent();
check("al volver a abrir conserva lo guardado en la propiedad", text.includes("GRAN OPORTUNIDAD") && text.includes("Beto Díaz") && await page.locator("#flyer-c1").inputValue() === "#7a1f3d", text);
must("precio", await owner(`/api/catalog/${casa}`, "PATCH", { price: 160_000_000 }));
await openProperty();
check("un cambio de precio en la propiedad llega al volante", (await preview().textContent()).includes("$1,600,000.00"));
await page.getByLabel("Replicar cambios en los 4").uncheck();
await page.getByRole("button", { name: "Volante 2" }).click();
await page.locator("#flyer-status").fill("Remate");
check("sin replicar, cambia solo el volante elegido", ((await preview().textContent()).match(/REMATE/g) ?? []).length === 1);
await page.getByRole("button", { name: "Cerrar" }).click();
check("avisa antes de perder cambios", await page.getByText("Tienes cambios sin guardar.").isVisible());
await page.getByRole("button", { name: "Descartar" }).click();

// ── Permisos ──
const setup = must("editor", await owner("/api/catalog/flyer"));
let res = await beto("/api/catalog/flyer", "PUT", { flyers: [{ productId: casa, templateId: null, edits: {} }] });
check("un asesor no guarda el volante de una propiedad ajena", res.status === 404, res);
check("un asesor no lee volantes de propiedades ajenas", must("beto", await beto("/api/catalog/flyer")).saved.length === 0);
res = await beto(`/api/catalog/flyer/templates/${setup.templates[0].id}`, "DELETE");
check("un asesor no borra plantillas de otros", res.status === 404, res);
res = await owner("/api/catalog/flyer", "PUT", { flyers: [{ productId: casa, templateId: null, edits: { title: "x".repeat(81) } }] });
check("el servidor rechaza textos que no caben", res.status === 422, res);
res = await owner(`/api/catalog/flyer/templates/${setup.templates[0].id}`, "PATCH", { isDefault: true });
check("administración elige la plantilla predeterminada", res.json?.template?.isDefault === true, res);

// ── Sección Volantes, diseño libre ──
await page.goto(`${BASE}/dashboard`);
check("el menú muestra Volantes en lugar de Ofertas", await page.locator('a[href="/volantes"]').count() > 0 && await page.locator('a[href="/ofertas"]').count() === 0);
await page.goto(`${BASE}/volantes`);
await page.getByRole("button", { name: "Crear volante" }).click();
const fill = async (values, target = page) => { for (const [key, value] of Object.entries(values)) await target.locator(`#flyer-${key}`).fill(value); };
await fill({
  name: "Taller de enero", brand: "Casa Creativa", tag: "Cupo limitado", status: "Evento", title: "Taller de acuarela", loc: "Sábado 16 de enero, 10 am", pl: "Inversión", price: "450", fin: "Incluye material",
  feat: "Principiantes\nGrupos pequeños\nCafé incluido", info: "Aprende las bases de la acuarela en una mañana.", adv: "Lupita Mora", tel: "664 111 2233",
  c1: "#0f766e", c2: "#f97316", background: "#fff7e6", ink: "#3b2410", "spec-0-label": "Duración", "spec-0-value": "3 horas", "spec-1-label": "Cupo", "spec-1-value": "12",
});
await page.locator("#flyer-photo").setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await image("#c2577a") });
await page.getByText("Foto agregada.").waitFor();
text = await preview().textContent();
check("imprime los textos libres y nada de inmuebles", ["TALLER DE ACUARELA", "DURACIÓN", "INFORMES", "$450.00"].every((part) => text.includes(part)) && !/ASESOR|RECÁM|TERRENO/.test(text), text);
check("lleva una sola foto por volante", await preview().locator("image").count() === 4);
check("el QR va al WhatsApp escrito", await page.getByText("El QR abre el WhatsApp +526641112233.").isVisible());
await shot("libre-editor");
await download("libre");
await page.getByText(/Volante guardado/).waitFor();
await tryLayouts("libre", ["TALLER DE ACUARELA", "$450.00", "3 HORAS", "LUPITA MORA", "CAFÉ INCLUIDO"]);
await page.getByLabel("Replicar cambios en los 4").uncheck();
await page.locator('[data-flyer-layout="lateral"]').click();
await shot("libre-mezcla");
const layouts = async () => [...new Set(await preview().locator("image").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("width"))))].length;
check("sin replicar, solo un volante cambia de diseño", await layouts() === 2);
await page.locator('[data-flyer-layout="clasico"]').click();
await page.getByLabel("Replicar cambios en los 4").check();
await page.locator("#flyer-photo").setInputFiles({ name: "cuadrada.jpg", mimeType: "image/jpeg", buffer: await image("#3a6ea5", 1080, 1080) });
await page.getByText("Foto agregada.").waitFor();
const box = await preview().locator("image").first().evaluate((node) => ["width", "height"].map((key) => Number(node.getAttribute(key))));
check("una foto cuadrada se acomoda en horizontal", box[0] > box[1] * 2, box);
await shot("libre-horizontal");
await download("libre-horizontal");
await page.getByText(/PDF descargado/).waitFor();
await page.locator("#flyer-photo").setInputFiles({ name: "malo.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no es una foto") });
check("explica cuando el archivo no es una foto", await page.getByText("No se pudo leer la foto.").waitFor().then(() => true, () => false));
await page.getByRole("button", { name: "Cerrar" }).click();
await page.getByRole("button", { name: "Duplicar Taller de enero" }).click();
await page.getByText("Taller de enero (copia)").waitFor();
await shot("libre-lista");
await page.reload();
await page.getByRole("button", { name: "Eliminar Taller de enero (copia)" }).click();
await page.getByRole("button", { name: "Sí, eliminar" }).click();
await page.getByText("Taller de enero (copia)").waitFor({ state: "detached" });
check("duplica y elimina", await page.locator("[data-volante-id]").count() === 1);
const flyer = must("volantes", await owner("/api/volantes")).flyers[0];
check("un asesor no ve los volantes de otros", must("beto", await beto("/api/volantes")).flyers.length === 0);
res = await beto(`/api/volantes/${flyer.id}`, "PUT", { name: "x", designs: flyer.designs });
check("un asesor no cambia los volantes de otros", res.status === 404, res);
const other = browserSession();
must("otra alta", await other("/api/auth/sign-up/email", "POST", { email: emailOf("otra"), password: PASSWORD, name: "Otra" }));
must("otro negocio", await other("/api/auth/organization", "POST", { name: `Otro ${run}` }));
res = await other(`/api/volantes/photos/${flyer.designs[0].photo}`);
check("otro negocio no abre la foto", res.status === 404, res);

// ── Logo ──
// Marca ancha con mucho margen vacío, como suelen subirse.
const wide = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="#fff"/><path d="M150 520 260 380l110 140z" fill="#d49a2a"/><text x="390" y="520" font-family="sans-serif" font-size="130" font-weight="700">ARVE</text></svg>')).png().toBuffer();
const logoForm = (buffer, name = "logo.png") => { const form = new FormData(); form.set("file", new File([buffer], name, { type: "image/png" })); return form; };
must("logo", await owner("/api/settings/business/logo", "POST", logoForm(wide)));
await page.goto(`${BASE}/volantes`);
await page.getByRole("button", { name: "Crear volante" }).click();
await page.locator("[data-flyer-logo-field]").waitFor();
const logos = () => preview().locator("[data-flyer-logo]");
check("un volante nuevo trae el logo de la empresa en los cuatro", await logos().count() === 4 && await logos().first().getAttribute("data-flyer-logo") === "empresa" && !(await preview().textContent()).includes("Tu marca"));
const size = await logos().first().evaluate((node) => ["width", "height"].map((key) => Number(node.getAttribute(key))));
check("sale grande y sin el margen vacío del archivo", size[0] / size[1] > 3 && size[1] > 25, size);
await shot("logo-empresa");
for (const layout of ["portada", "lateral", "clasico"]) {
  await page.locator(`[data-flyer-layout="${layout}"]`).click();
  check(`el diseño ${layout} lleva el logo`, await logos().count() === 4);
  await shot(`logo-${layout}`);
  const pdf = await download(`logo-${layout}`);
  check(`y su PDF también (${layout})`, pdf.includes("/Subtype /Image"));
  await page.getByText(/PDF descargado/).waitFor();
}
await page.getByRole("button", { name: "Quitar logo" }).click();
await page.locator("#flyer-brand").fill("Marca con letras");
check("sin logo sale el texto de la marca", await logos().count() === 0 && (await preview().textContent()).includes("Marca con letras"));
await page.locator("#flyer-brand").fill("");
check("y sin texto no sale nada", !(await preview().textContent()).includes("Marca"));
await page.locator("#flyer-logo").setInputFiles({ name: "otro.png", mimeType: "image/png", buffer: await sharp({ create: { width: 300, height: 300, channels: 3, background: "#aa2244" } }).composite([{ input: await image("#ffffff", 120, 120), left: 90, top: 90 }]).png().toBuffer() });
await page.getByText("Logo agregado.").waitFor();
check("se puede poner otro logo solo para volantes", /^flg_/.test(await logos().first().getAttribute("data-flyer-logo")));
await shot("logo-propio");
await page.locator("#flyer-name").fill("Con otro logo");
await page.getByRole("button", { name: "Guardar", exact: true }).click();
await page.getByText("Volante guardado.").waitFor();
await page.reload();
await page.getByRole("button", { name: "Abrir Con otro logo" }).click();
check("al volver a abrir conserva ese logo", /^flg_/.test(await logos().first().getAttribute("data-flyer-logo")));
const customId = await logos().first().getAttribute("data-flyer-logo");
await page.getByRole("button", { name: "Usar el de la empresa" }).click();
check("y se regresa al de la empresa con un toque", await logos().first().getAttribute("data-flyer-logo") === "empresa");
await page.locator("#flyer-logo").setInputFiles({ name: "malo.png", mimeType: "image/png", buffer: Buffer.from("no es un logo") });
check("explica cuando el archivo no sirve", await page.getByText("No se pudo leer el logo.").waitFor().then(() => true, () => false));
res = await other(`/api/volantes/logos/${customId}`);
check("otro negocio no abre ese logo", res.status === 404, res);
await openProperty();
check("el volante de una propiedad también trae el logo", await logos().count() === 4);
await shot("logo-propiedad");
await page.getByRole("button", { name: "Quitar logo" }).click();
check("y ahí también se quita", await logos().count() === 0 && (await preview().textContent()).includes("LUMARK PROPIEDADES"));

// ── Celular ──
const phone = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined });
await phone.addCookies(cookies);
const mobile = await phone.newPage();
mobile.setDefaultTimeout(20_000);
await mobile.goto(`${BASE}/volantes`);
await mobile.getByRole("button", { name: "Editar" }).first().click();
await mobile.locator("#flyer-tag").waitFor();
const fits = () => mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
check("el editor cabe en el celular", await fits());
await mobile.locator('[data-flyer-layout="lateral"]').tap();
check("en el celular se elige otro diseño", await mobile.locator('[data-flyer-layout="lateral"]').getAttribute("aria-pressed") === "true");
await shot("libre-celular-editar", mobile);
await mobile.getByRole("button", { name: "Vista previa" }).click();
check("la vista previa cabe en el celular", await preview(mobile).isVisible() && await fits());
await shot("libre-celular-vista", mobile);
check("sin errores en la página", pageErrors.length === 0, pageErrors);

await browser.close();
console.log(failures ? `\n${failures} fallos` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

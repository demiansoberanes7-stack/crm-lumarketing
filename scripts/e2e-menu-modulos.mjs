/**
 * E2E en teléfono de: servicios del proveedor primero, insumos con sus cifras,
 * sucursal con enlace de Google Maps, bloque de usuario, logo en modo oscuro e
 * IA por canal solo en Agente.
 *
 * Uso: APP_BASE_URL=http://localhost:3000 node scripts/e2e-menu-modulos.mjs
 * Requiere ALLOW_SIGNUP=true y DATABASE_URL local. SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import sharp from "sharp";
import { chromium, devices } from "playwright";
import { sinAccesosRapidos } from "./lib/accesos-rapidos.mjs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-menu-modulos solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const sql = postgres(DB, { max: 1, onnotice: () => undefined });
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
  const context = await browser.newContext({ ...iphone, serviceWorkers: "block", baseURL: BASE, locale: "es-MX" });
  context.setDefaultTimeout(20_000);
  const must = async (path, method = "GET", data, extra = {}) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}), ...extra });
    if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
    return res.json().catch(() => null);
  };
  await must("/api/auth/sign-up/email", "POST", { email: `menu-${run}@e2e.test`, password: "password-e2e-123", name: "Axel Prueba" });
  await must("/api/auth/organization", "POST", { name: `Menú ${run}` });
  const [{ organization_id: org }] = await sql`select organization_id from member m join "user" u on u.id = m.user_id where u.email = ${`menu-${run}@e2e.test`}`;
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = async (name) => { if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
  /** Recién cargada, la pantalla puede ignorar el primer toque. */
  const tapUntil = async (target, seen) => {
    for (let i = 0; i < 20 && !(await seen.isVisible()); i++) { await target.tap({ timeout: 2_000 }).catch(() => undefined); await page.waitForTimeout(300); }
    await seen.waitFor();
  };

  console.log("== Proveedor ==");
  const { supplier } = await must("/api/suppliers", "POST", { name: "Luis Proveedor" });
  await must(`/api/suppliers/${supplier.id}/services`, "POST", { title: "Impresión de lona", costCents: 100_000, profitPercentBps: 4000 });
  await page.goto("/suppliers");
  const services = page.locator("[data-supplier-services]");
  await tapUntil(page.getByText("Luis Proveedor").first(), services);
  await services.getByText("Impresión de lona", { exact: true }).first().waitFor();
  const brief = await services.innerText();
  check("a la vista solo nombre, costo de venta y ganancia", ["Impresión de lona", "$1,400.00", "$400.00"].every((part) => brief.includes(part)) && !brief.includes("$1,000.00") && !brief.includes("Eliminar"), brief);
  await services.locator("[data-supplier-offer] > button").first().tap();
  const text = await services.innerText();
  check("la ficha no enseña lo que cobra el proveedor", ["$400.00", "$1,400.00", "Costo de venta"].every((part) => text.includes(part)) && !text.includes("$1,000.00"), text);
  const above = await page.evaluate(() => document.querySelector("[data-supplier-services]").getBoundingClientRect().top < document.querySelector("[data-supplier-record]").getBoundingClientRect().top);
  check("los servicios van antes que los datos", above);
  await shot("proveedor-servicios");
  const tapField = async (label, value) => {
    const field = page.locator(`[data-inline-field="${label}"]`);
    await field.getByRole("button").first().tap();
    const input = field.locator("input");
    await input.fill(value);
    const done = page.waitForResponse((r) => r.request().method() === "PATCH");
    await input.press("Enter");
    return (await done).status();
  };
  await services.getByText("Cambiar precio").tap();
  check("el costo del servicio se corrige tocándolo", await tapField("Nos cuesta", "2,000") === 200);
  await services.getByText("$2,800.00").first().waitFor();
  check("y el precio se recalcula solo", (await services.innerText()).includes("$800.00"));
  check("la ganancia también", await tapField("Ganancia (%)", "50") === 200 && await services.getByText("$3,000.00").first().waitFor().then(() => true, () => false));
  const phoneField = page.locator('[data-supplier-record] [data-inline-field="Teléfono"]');
  await phoneField.scrollIntoViewIfNeeded();
  const target = await phoneField.getByRole("button").boundingBox();
  check("cada dato del proveedor se toca cómodo y sin lápiz", target.height >= 44 && await page.locator("[data-supplier-record] [data-inline-field] button svg").count() === 0, target);
  await phoneField.getByRole("button").tap();
  await page.waitForTimeout(500);
  const middle = await phoneField.locator("input").evaluate((el) => { const box = el.getBoundingClientRect(); return (box.top + box.bottom) / 2 / innerHeight; });
  check("al escribir, el campo queda hacia el centro de lo visible", middle > 0.12 && middle < 0.5, middle);
  await shot("proveedor-editando");
  await phoneField.locator("input").press("Escape");

  console.log("== Insumos ==");
  await must("/api/modulo-insumos", "POST", { name: "Azúcar morena", unit: "kg", unitPriceCents: 3000, minimumQuantity: 2, openingQuantity: 2.1447 });
  await must("/api/modulo-insumos", "POST", { name: "Chocolate", unit: "kg", unitPriceCents: 20000, minimumQuantity: 5, openingQuantity: 1 });
  const { product } = await must("/api/catalog", "POST", { name: "Galleta", tipo: "producto", price: 5000 });
  const { instructivo } = await must("/api/modulo-insumos/instructivos", "POST", { productId: product.id });
  const { insumos } = await must("/api/modulo-insumos");
  await must(`/api/modulo-insumos/instructivos/${instructivo.id}`, "PUT", { expectedVersion: instructivo.version, name: "Galleta", instructionsText: "", lines: [{ materialId: insumos.find((item) => item.name === "Chocolate").id, quantity: 0.1, wastePercent: 0 }] });
  await page.goto("/modulo-insumos");
  const cards = page.locator("[data-materials] > li");
  await cards.first().waitFor();
  const first = await cards.first().innerText();
  check("lo que falta sale primero", first.includes("Chocolate") && first.includes("Falta comprar"), first);
  check("dice para cuántas piezas alcanza", first.replace(/\s+/g, " ").includes("Alcanza para 10 de Galleta"), first);
  check("la cantidad se lee sin cortarse", (await cards.nth(1).innerText()).includes("2.14 kg"), await cards.nth(1).innerText());
  check("el valor suma existencia por precio", (await page.locator("[data-materials-summary]").innerText()).includes("$264.34"), await page.locator("[data-materials-summary]").innerText());
  await shot("insumos");
  await page.getByRole("button", { name: /Por reabastecer/ }).tap();
  check("«Por reabastecer» filtra la lista", (await cards.count()) === 1, await cards.count());

  console.log("== Sucursales ==");
  const { branch } = await must("/api/branches", "POST", { name: "Centro" });
  await page.route("**/api/catalog/location-from-map-url", (route) => route.fulfill({ json: { location: { query: "Av. Revolución 100, Tijuana", latitude: "32.5", longitude: "-117", canonicalUrl: "https://maps.app.goo.gl/AbC" } } }));
  await page.goto("/branches");
  const address = page.getByPlaceholder("Dirección o enlace de Google Maps");
  const edit = page.getByRole("button", { name: "Editar" }).first();
  await tapUntil(page.getByRole("button", { name: "Abrir Centro" }), edit);
  await tapUntil(edit, address);
  await address.fill("https://maps.app.goo.gl/AbC123");
  await address.blur();
  await page.getByText("Enlace de Google Maps guardado").waitFor();
  check("pegar el enlace llena la dirección", await page.waitForFunction(() => [...document.querySelectorAll("input")].some((el) => el.value === "Av. Revolución 100, Tijuana")).then(() => true, () => false));
  await page.getByRole("button", { name: "Guardar cambios" }).tap();
  const map = page.getByRole("link", { name: "Ver en Google Maps" });
  await map.waitFor();
  check("la sucursal abre ese punto", (await map.getAttribute("href")) === "https://maps.app.goo.gl/AbC123", await map.getAttribute("href"));
  const [saved] = await sql`select address from branch where id = ${branch.id}`;
  check("se guardan dirección y enlace", saved.address === "Av. Revolución 100, Tijuana https://maps.app.goo.gl/AbC123", saved);
  await shot("sucursal");

  console.log("== Menú, logo y usuario ==");
  const logo = await sharp({ create: { width: 400, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from('<svg width="400" height="400"><text x="10" y="220" font-size="110" font-weight="900" font-family="sans-serif"><tspan fill="#d9a441">A</tspan><tspan fill="#111">RVEO</tspan></text></svg>') }]).png().toBuffer();
  const branding = await context.request.post(`${BASE}/api/settings/business/logo`, { headers: { origin: BASE }, multipart: { file: { name: "logo.png", mimeType: "image/png", buffer: logo } } });
  check("el logo se sube", branding.ok(), `${branding.status()} ${await branding.text()}`);
  await context.addCookies([{ name: "zorro-theme", value: "dark", url: BASE }]);
  await page.goto("/inicio");
  const block = page.getByRole("button", { name: /^Cuenta y avatar de/ });
  await tapUntil(page.getByRole("button", { name: "Abrir menú de navegación" }), block);
  const image = page.locator("aside img").first();
  await image.waitFor();
  await page.waitForTimeout(400);
  const filter = await image.evaluate((el) => getComputedStyle(el).filter);
  check("en modo oscuro el logo pasa a blanco y grises", filter.includes("invert(1)") && filter.includes("grayscale(1)"), filter);
  await shot("menu-oscuro");
  // El toque va sobre el nombre, no sobre el icono.
  await block.getByText("Axel Prueba").tap();
  check("tocar el nombre abre la cuenta", await page.getByRole("link", { name: "Ajustes" }).isVisible() && await page.getByText("Tu avatar").isVisible());
  await shot("menu-cuenta");
  await context.addCookies([{ name: "zorro-theme", value: "light", url: BASE }]);

  console.log("== IA por canal ==");
  await sql`insert into contact ${sql({ id: `ct_${run}`, organization_id: org, channel: "messenger", wa_identity: `m-${run}`, name: "Cliente Messenger" })}`;
  await sql`insert into conversation ${sql({ id: `cv_${run}`, organization_id: org, contact_id: `ct_${run}`, channel: "messenger", last_message_at: new Date() })}`;
  await page.goto("/agent");
  const channels = page.locator("[data-agent-channels]");
  await tapUntil(page.getByRole("tab", { name: "Capacidades" }), channels);
  const toggle = channels.getByRole("switch").first();
  const channel = (await toggle.getAttribute("aria-label")).replace("IA en ", "");
  const put = page.waitForResponse((res) => res.url().includes("/api/agent/profile") && res.request().method() === "PUT");
  await toggle.tap();
  check("el canal se apaga en Agente y se guarda al momento", (await put).ok() && (await must("/api/agent/profile")).profile.disabledChannels.length === 1, channel);
  await channels.scrollIntoViewIfNeeded();
  await shot("agente-canales");
  await page.goto(`/inbox?contact=ct_${run}`);
  const details = page.getByRole("switch", { name: "IA en esta conversación" });
  await tapUntil(page.getByRole("button", { name: /detalles/i }).first(), details);
  check("en el chat ya no está el interruptor del canal", (await page.getByRole("switch", { name: /IA en el canal/ }).count()) === 0);
  await shot("chat-detalles");
  console.log("== Dashboard, calendario y conocimiento ==");
  await page.goto("/dashboard");
  const metrics = page.locator("[data-dashboard-metrics]");
  await metrics.waitFor();
  const [left, right] = await metrics.evaluate((el) => [...el.children].slice(0, 2).map((child) => child.getBoundingClientRect().top));
  check("dos cifras por renglón en el teléfono", left === right, [left, right]);
  await shot("dashboard");
  const probe = await context.request.post(`${BASE}/api/bookings`, { headers: { origin: BASE }, data: { kind: "session", startUtc: new Date(Date.now() - 86_400_000).toISOString(), title: "sonda", durationMinutes: 30 } });
  const { slots = [] } = await probe.json();
  await must("/api/bookings", "POST", { kind: "session", startUtc: slots[0].startUtc, title: "Visita Villa del Sol", durationMinutes: 30 });
  await page.goto("/bookings");
  const list = page.locator("[data-agenda-list]").filter({ hasText: "Visita Villa del Sol" });
  if (!(await list.waitFor({ timeout: 5_000 }).then(() => true, () => false))) { await page.getByRole("button", { name: "Mes siguiente" }).tap(); await list.waitFor(); }
  check("el calendario del teléfono es una lista", await list.getByText("Visita Villa del Sol").isVisible() && (await page.getByRole("grid").count()) === 0);
  await shot("calendario-lista");
  await list.getByText("Visita Villa del Sol").tap();
  check("tocar una cita la abre", await page.getByRole("dialog").first().waitFor().then(() => true, () => false));
  await page.goto("/inicio");
  const upload = page.getByRole("button", { name: "Cargar .md" });
  await tapUntil(page.getByRole("button", { name: "Conocimiento" }), upload);
  await page.getByLabel("Elegir archivos .md").setInputFiles({ name: "politicas.md", mimeType: "text/markdown", buffer: Buffer.from("# Garantía\nDura doce meses.") });
  await page.getByText("politicas.md").waitFor();
  check("el .md queda cargado", (await must("/api/copilot/knowledge")).documents.length === 1);
  await shot("conocimiento");
  await page.getByLabel("Elegir archivos .md").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: Buffer.from("x") });
  check("otro tipo de archivo se rechaza", await page.getByText("Solo se aceptan archivos .md.").waitFor().then(() => true, () => false));
  await must("/api/settings/team", "POST", { name: "Asesor", email: `asesor-${run}@e2e.test`, password: "password-e2e-123", role: "member" });
  const team = await browser.newContext({ baseURL: BASE });
  await sinAccesosRapidos(team);
  await team.request.post(`${BASE}/api/auth/sign-in/email`, { headers: { origin: BASE }, data: { email: `asesor-${run}@e2e.test`, password: "password-e2e-123" } });
  check("un asesor no puede cargar ni ver los documentos", (await team.request.get(`${BASE}/api/copilot/knowledge`)).status() === 403 && (await team.request.post(`${BASE}/api/copilot/knowledge`, { headers: { origin: BASE }, multipart: { file: { name: "a.md", mimeType: "text/markdown", buffer: Buffer.from("x") } } })).status() === 403);
  const guest = await team.newPage();
  await guest.goto("/inicio");
  await guest.getByRole("button", { name: "Nueva conversación" }).waitFor();
  check("ni le aparece el botón", (await guest.getByRole("button", { name: "Conocimiento" }).count()) === 0);
  await team.close();
  console.log("== Menú con el dedo ==");
  await page.goto("/suppliers");
  await page.getByText("Luis Proveedor").first().waitFor();
  await page.waitForTimeout(800);
  const touch = await context.newCDPSession(page);
  const swipe = async (from, to, y = 520, dy = 0) => {
    const at = (x, top) => [{ x, y: top }];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from, y) });
    for (let i = 1; i <= 8; i += 1) { await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + ((to - from) * i) / 8, y + (dy * i) / 8) }); await page.waitForTimeout(30); }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(450);
  };
  const opened = () => page.locator("#menu-principal").evaluate((node) => node.getBoundingClientRect().left === 0 && getComputedStyle(node).visibility === "visible");
  await swipe(100, 130, 520, 200);
  check("bajar por la lista no abre el menú", !(await opened()));
  await swipe(8, 260);
  check("el borde se queda para «volver» del iPhone", !(await opened()));
  await swipe(90, 320);
  check("deslizar a la derecha abre el menú", await opened());
  await shot("menu-deslizado");
  await swipe(280, 60);
  check("deslizar a la izquierda lo guarda", !(await opened()));
  check("sin errores de JavaScript", errors.length === 0, errors);
} catch (error) {
  failures += 1;
  console.error(error);
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} comprobaciones fallaron` : "\nTodo bien");
process.exit(failures ? 1 : 0);

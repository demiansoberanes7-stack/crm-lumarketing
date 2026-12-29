/**
 * E2E de Proveedores: servicios e insumos con su unidad, enlace con el módulo
 * Insumos, categorías que decide cada negocio y la lupa que no abre el teclado.
 *
 * Necesita una base local, DATABASE_URL y ALLOW_SIGNUP=true.
 */
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-proveedores solo puede ejecutarse contra localhost y una base local");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const sql = postgres(DB, { max: 1, onnotice: () => undefined });
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});

async function person(email, options = {}) {
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", ...options });
  context.setDefaultTimeout(20_000);
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const must = async (...args) => {
    const res = await call(...args);
    if (res.status >= 400) throw new Error(`${args[1] ?? "GET"} ${args[0]}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  return { context, call, must, email };
}

try {
  const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
  const owner = await person(`dueno-prov-${run}@e2e.test`, iphone);
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name: "Dueño" });
  await owner.call("/api/auth/organization", "POST", { name: `Proveedores ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${owner.email} limit 1`;
  const { supplier } = await owner.must("/api/suppliers", "POST", { name: "Ceras del Norte", category: "materiales" });
  const services = `/api/suppliers/${supplier.id}/services`;
  const material = async (name) => (await sql`select * from modulo_insumos_material where organization_id = ${org} and name = ${name}`);
  const page = await owner.context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = (name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);

  console.log("== Insumo desde la ficha ==");
  await page.goto("/suppliers");
  await page.getByText("Ceras del Norte").first().tap();
  await page.getByRole("button", { name: "Servicio o insumo" }).tap();
  await page.getByRole("button", { name: /^Insumo/ }).tap();
  await page.getByLabel("Nombre del insumo").fill("Cera de soya");
  await page.getByLabel("Se vende por").selectOption("kg");
  await page.getByLabel(/^Costo por kilo/).fill("180.50");
  check("un insumo no pide ganancia", (await page.getByLabel(/^Ganancia/).count()) === 0);
  await shot("proveedor-insumo-form");
  await page.getByRole("button", { name: "Guardar insumo" }).tap();
  const row = page.locator('[data-supplier-offer="Cera de soya"]');
  await row.waitFor();
  const listed = (await row.innerText()).replace(/\s+/g, " ").trim();
  check("en la lista se ve cuánto cuesta el insumo y su medida", listed === "Cera de soya $180.50 por kilo", listed);
  await shot("proveedor-lista");
  await row.getByRole("button", { name: /^Cera de soya/ }).tap();
  const cost = page.locator('[data-inline-field="Costo"]');
  await cost.waitFor();
  check("al abrirlo se ven el costo y la medida", (await cost.innerText()).includes("180.50") && /kilo/i.test(await row.locator('[data-inline-field="Se vende por"], [data-readonly]').last().innerText()), await row.innerText());
  check("al tocarlo aparecen sus datos y acciones", (await row.getByRole("button", { name: "Desactivar" }).isVisible()) && (await row.getByRole("button", { name: "Eliminar" }).isVisible()) && (await row.getByRole("link", { name: "Ver en Insumos" }).isVisible()));
  await shot("proveedor-insumo");
  await row.getByRole("button", { name: /^Cera de soya/ }).tap();
  check("al tocarlo otra vez se cierra", (await cost.count()) === 0);
  let [cera] = await material("Cera de soya");
  check("aparece en Insumos con su precio y unidad", cera?.unit === "kg" && Number(cera?.unit_price_cents) === 18_050, cera);

  console.log("== El costo y el módulo Insumos ==");
  const list = async () => (await owner.must(services)).services;
  const [offer] = await list();
  await owner.must(`${services}/${offer.id}`, "PATCH", { costCents: 20_000 });
  [cera] = await material("Cera de soya");
  check("si sube el costo, sube en Insumos", Number(cera.unit_price_cents) === 20_000, cera);
  await sql`update modulo_insumos_material set unit_price_cents = 25000 where id = ${cera.id}`;
  await owner.must(`${services}/${offer.id}`, "PATCH", { costCents: 21_000 });
  [cera] = await material("Cera de soya");
  check("un precio puesto a mano en Insumos se respeta", Number(cera.unit_price_cents) === 25_000, cera);
  await owner.must(services, "POST", { kind: "insumo", title: "cera de SOYA", unit: "kg", costCents: 100 });
  check("mismo nombre y unidad: no duplica el insumo", (await sql`select id from modulo_insumos_material where organization_id = ${org}`).length === 1);
  check("un insumo sin unidad se rechaza", (await owner.call(services, "POST", { kind: "insumo", title: "Pabilo", costCents: 100 })).status >= 400);
  check("un insumo con ganancia se rechaza", (await owner.call(`${services}/${offer.id}`, "PATCH", { profitPercentBps: 500 })).status === 422);
  await owner.must(`${services}/${offer.id}`, "DELETE");
  check("quitarlo del proveedor no borra el insumo", (await material("Cera de soya")).length === 1);

  console.log("== Servicio ==");
  await owner.must(services, "POST", { title: "Entrega a domicilio", costCents: 10_000, profitPercentBps: 2_500 });
  const delivery = (await list()).find((item) => item.title === "Entrega a domicilio");
  check("un servicio sigue calculando su precio", delivery?.kind === "servicio" && delivery.suggestedPriceCents === 12_500, delivery);

  console.log("== Asesor ==");
  const advisor = await person(`asesor-prov-${run}@e2e.test`);
  await advisor.must("/api/auth/sign-up/email", "POST", { email: advisor.email, password: PASSWORD, name: "Asesor" });
  const [{ id: advisorId }] = await sql`select id from "user" where email = ${advisor.email}`;
  await sql`delete from member where user_id = ${advisorId}`;
  await sql`insert into member (id, organization_id, user_id, role, created_at) values (${`mem_${run}`}, ${org}, ${advisorId}, 'member', now())`;
  await sql`update session set active_organization_id = ${org} where user_id = ${advisorId}`;
  const seen = await advisor.call(services);
  check("ve el servicio, sin costos ni insumos", seen.status === 200 && seen.json.services.length === 1 && seen.json.services[0].kind === "servicio" && seen.json.services[0].costCents === null, seen);
  check("no cambia las categorías", (await advisor.call("/api/suppliers/categories", "PUT", { categories: [] })).status === 403);

  console.log("== Categorías ==");
  await page.goto("/settings/suppliers");
  await page.locator("[data-supplier-categories]").waitFor();
  const saved = () => page.waitForResponse((res) => res.url().includes("/api/suppliers/categories") && res.request().method() === "PUT");
  const rename = page.locator('[data-inline-field="Categoría Materiales"]');
  await rename.getByRole("button").tap();
  let done = saved();
  await rename.locator("input").fill("Materia prima");
  await page.keyboard.press("Enter");
  check("se renombra tocando el nombre", (await done).status() === 200);
  await page.locator('[data-inline-field="Categoría Materia prima"]').waitFor();
  await page.getByLabel("Nombre de la categoría").fill("Imprenta");
  done = saved();
  await page.getByRole("button", { name: "Agregar categoría" }).tap();
  check("se agrega una nueva", (await done).status() === 200);
  await page.locator('[data-inline-field="Categoría Imprenta"]').waitFor();
  await page.getByRole("button", { name: "Quitar Logística" }).tap();
  done = saved();
  await page.getByRole("button", { name: "Quitar", exact: true }).tap();
  check("se quita una", (await done).status() === 200);
  await page.locator('[data-inline-field="Categoría Logística"]').waitFor({ state: "detached" });
  await shot("proveedor-categorias");
  await page.goto("/suppliers");
  check("el proveedor muestra el nombre nuevo", await page.getByRole("button", { name: /^Abrir ficha de/ }).filter({ hasText: "Materia prima" }).first().waitFor().then(() => true, () => false));
  await page.getByText("Ceras del Norte").first().tap();
  const options = await page.locator('[data-inline-field="Categoría"] select option').allInnerTexts();
  check("en la ficha se eligen las nuevas y no la quitada", options.includes("Imprenta") && !options.includes("Logística"), options);

  console.log("== Lupa ==");
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /buscar/i }).first().tap();
  const search = page.getByLabel("Buscar en todo el CRM");
  await search.waitFor();
  await page.waitForTimeout(400);
  const focused = () => search.evaluate((el) => el === document.activeElement);
  check("en el teléfono no abre el teclado", !(await focused()));
  await shot("lupa-telefono");
  await search.tap();
  check("al tocar el campo, sí", await focused());
  check("sin errores en la página", errors.length === 0, errors);
} catch (error) {
  failures += 1;
  console.log(`FAIL ${error.stack}`);
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

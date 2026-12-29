/**
 * «Inmobiliario» en el Dashboard: cierres, precios, rentas, metas, opciones para
 * prospectos, permisos y falla recuperable. Contra `next build` + `next start`.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const local = (url) => ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
if (!local(BASE) || !local(process.env.DATABASE_URL)) throw new Error("e2e-inmobiliario solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const digits = String(Date.now()).slice(-6);
const phone = (n) => `664${n}${digits}`;
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const errors = [];
async function session(viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  context.setDefaultTimeout(20_000);
  await context.route("**/api/events*", (route) => route.abort());
  context.on("page", (page) => page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.message}`)));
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
const emailOf = (name) => `${name.toLowerCase()}-${run}@e2e.test`;
async function business(name) {
  const who = await session();
  must("alta", await who.api("/api/auth/sign-up/email", "POST", { email: emailOf(name), password: PASSWORD, name }));
  must("negocio", await who.api("/api/auth/organization", "POST", { name: `${name} ${run}` }));
  return who;
}
async function advisor(owner, name) {
  must(name, await owner.api("/api/settings/team", "POST", { name, email: emailOf(name), password: PASSWORD, role: "member" }));
  const who = await session();
  must(`entrar ${name}`, await who.api("/api/auth/sign-in/email", "POST", { email: emailOf(name), password: PASSWORD }));
  return who;
}
const shot = async (page, name, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };

const owner = await business("Costa");
const other = await business("Valle");
const ana = await advisor(owner, "Ana");
const URL_ = "/api/dashboard/inmobiliario";
const read = async (who, query = "") => must("leer", await who.api(`${URL_}?period=30d${query}`));
const { members } = must("miembros", await owner.api("/api/members"));
const ANA = members.find((member) => member.email === emailOf("Ana")).userId;

// ── Vacío: no hay cifras inventadas ──
const empty = await read(owner);
check("sin datos no inventa cifras", empty.closings === 0 && empty.sold.length === 0 && empty.medianDaysToClose === null && empty.forecast.next === null && empty.goal.percent === null, empty);

// ── Cuatro casas parecidas, una carísima; una en renta y otra en dólares ──
const add = async (name, price, extra = {}, characteristics = {}) => {
  must(name, await owner.api("/api/catalog", "POST", { name, tipo: "inmueble", estado: "disponible", description: "Dos plantas.", price, currency: "MXN", ...extra,
    caracteristicas: { Operación: "Venta", Subtipo: "Casa", Ciudad: "Tijuana", Colonia: "Playas", "Superficie de construcción": "100", ...characteristics } }));
  return (await owner.api("/api/catalog")).json.products.find((item) => item.name === name).id;
};
const [uno, dos] = [await add("Casa Uno", 200_000_000), await add("Casa Dos", 210_000_000)];
await add("Casa Tres", 190_000_000);
const cara = await add("Casa Cara", 400_000_000);
const renta = await add("Depa Renta", 1_500_000, {}, { Operación: "Renta", Subtipo: "Departamento" });
const dolares = await add("Casa Dólares", 20_000_000, { currency: "USD" });
await sql`update catalog_product set created_at = now() - interval '50 days' where id in ${sql([uno, cara, dolares])}`;
const person = async (n, name, ficha) => {
  must(name, await owner.api("/api/contacts", "POST", { name, phone: phone(n) }));
  const [row] = await sql`select id, organization_id as org from contact where phone like ${`%${phone(n)}`}`;
  if (ficha) await sql`update contact set ficha = ${sql.json(ficha)} where id = ${row.id}`;
  return row;
};
const compra = await person(1, "Compradora Uno");
const renter = await person(2, "Inquilino Dos");
await person(3, "Eva Busca", { presupuesto: "$2,000,000.00", operacion: "Comprar", tipo_inmueble: "Casa", zona_interes: "Playas" });
must("asignar", await owner.api(`/api/contacts/${compra.id}`, "PATCH", { assignedUserId: ANA }));

// ── Una negociación aceptada con descuento, un cierre en renta y otro en dólares ──
const offer = must("oferta", await owner.api("/api/ofertas", "POST", { contactId: compra.id, propertyId: uno }));
must("aceptar", await owner.api(`/api/ofertas/${offer.id}/events`, "POST", { kind: "aceptada", amountCents: 190_000_000 }));
check("aceptar la oferta todavía no es un cierre", (await read(owner)).closings === 0);
const close = async (who, body) => must("cierre", await owner.api(`/api/contacts/${who}/cierres`, "POST", body));
await close(compra.id, { offerId: offer.id, earningCents: 9_500_000, propertyStatus: "vendido" });
await close(renter.id, { productId: renta, amountCents: 1_400_000, currency: "MXN", propertyStatus: "rentado" });
await close(renter.id, { productId: dolares, amountCents: 19_000_000, currency: "USD" });
await close(renter.id, { amountCents: 5_000_000, currency: "MXN" });
await sql`insert into rental_contract (id, organization_id, contact_id, inventory_id, tenant_name, monthly_rent, start_date, end_date) values (${`rc_${run}`}, ${compra.org}, ${renter.id}, ${renta}, 'Inquilino Dos', 1400000, now()::date - 300, now()::date + 20)`;
await sql`insert into charge (id, organization_id, rental_contract_id, contact_id, concept, total_amount, due_date) values (${`chg_${run}`}, ${compra.org}, ${`rc_${run}`}, ${renter.id}, 'Renta', 1400000, now() - interval '9 days')`;

const all = await read(owner);
const pesos = (rows, currency = "MXN") => rows.find((row) => row.currency === currency)?.cents;
check("cuenta los cierres con propiedad y avisa del que no tiene", all.closings === 3 && all.closingsWithoutProperty === 1, all);
check("no suma venta con renta ni pesos con dólares", pesos(all.sold) === 190_000_000 && pesos(all.sold, "USD") === 19_000_000 && all.rented.length === 1 && pesos(all.rented) === 1_400_000, [all.sold, all.rented]);
check("la ganancia es lo que se va a cobrar", pesos(all.earned) === 9_500_000 && all.collected.length === 0, all.earned);
check("compara el precio de lista con el de cierre", all.gap.medianPercent === -5 && all.gap.samples === 1, all.gap);
check("no señala un precio sin tres parecidas", all.price.flags.length === 0, all.price.flags);
check("avisa de la propiedad quieta y no de la negociada", all.quiet.some((row) => row.id === cara) && !all.quiet.some((row) => row.id === uno), all.quiet);
check("la renta por vencer y atrasada sale en su lista", all.rentals.active === 1 && all.rentals.attention[0]?.overdue === true && Math.abs(all.rentals.attention[0].days - 20) <= 1, all.rentals);
check("ofrece al prospecto solo lo que cabe en su presupuesto", all.matches.length === 1 && all.matches[0].options.map((item) => item.name).join() === "Casa Tres", all.matches);
await add("Casa Cuatro", 200_000_000);
check("con tres parecidas señala la cara", (await read(owner)).price.flags.map((row) => row.id).join() === cara);

// ── Permisos ──
const own = await read(ana);
check("un asesor ve sus cierres, sin dinero del negocio ni metas ajenas", own.closings === 1 && own.earned === null && own.goals === null && own.advisors.length === 0 && own.scope.advisors.length === 0, own);
check("un asesor no ve prospectos de otra persona", own.matches.length === 0, own.matches);
check("un asesor no consulta a otra persona ni cambia metas", (await ana.api(`${URL_}?asesor=otra`)).status === 403 && (await ana.api(URL_, "PUT", { teamCents: 1, advisors: {} })).status === 403);
check("la persona elegida da los mismos números que ella ve", (await read(owner, `&asesor=${ANA}`)).closings === own.closings);
const foreign = await read(other);
check("otro negocio no ve nada", foreign.closings === 0 && foreign.inventory.available === 0 && foreign.rentals.active === 0 && foreign.matches.length === 0, foreign);
check("una meta no válida se rechaza", (await owner.api(URL_, "PUT", { teamCents: -5, advisors: {} })).status === 422 && (await owner.api(URL_, "PUT", { teamCents: null, advisors: { nadie: 100 } })).status === 422);

// ── Anular un cierre lo quita de todos lados ──
const { closings } = must("cierres", await owner.api(`/api/contacts/${renter.id}/cierres`));
must("anular", await owner.api(`/api/cierres/${closings.find((row) => row.currency === "USD").id}`, "DELETE"));
check("un cierre anulado deja de contar", (await read(owner)).closings === 2);

// ── En pantalla ──
const view = await owner.context.newPage();
await view.goto(`${BASE}/dashboard`);
await view.getByRole("button", { name: "Ir al CRM" }).click();
await view.getByRole("link", { name: "Inmobiliario", exact: true }).click();
await view.waitForURL("**/dashboard/inmobiliario");
await view.locator("[data-real-estate-totals]").waitFor();
await view.getByText("Cambiar metas").click();
await view.getByLabel("Todo el equipo").fill("3800000");
await view.getByLabel("Ana", { exact: true }).fill("1900000");
await view.getByRole("button", { name: "Guardar metas" }).click();
await view.getByText("Metas guardadas").waitFor();
await view.reload();
await view.locator("[data-goal-progress]").getByText("50%").waitFor();
check("la meta guardada muestra el avance del mes", (await read(ana)).goal.percent === 100);
await shot(view, "inmobiliario");
await view.setViewportSize({ width: 390, height: 844 });
check("cabe en el teléfono", await view.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("[data-real-estate] *")].every((item) => item.getBoundingClientRect().right <= innerWidth + 1)));
if (SHOTS) for (const [name, text] of [["arriba", "Cierres"], ["precios", "Precio por m²"], ["final", "Lo que viene"]]) {
  await view.locator("[data-real-estate]").getByText(text, { exact: true }).first().evaluate((node) => node.scrollIntoView({ block: "start" }));
  await shot(view, `inmobiliario-${name}`);
}
await view.route(`**${URL_}*`, (route) => route.fulfill({ status: 500, body: "{}" }));
await view.getByLabel("Período").selectOption("1y");
await view.getByText("No se pudieron leer las cifras inmobiliarias.").waitFor();
await view.unroute(`**${URL_}*`);
await view.getByRole("button", { name: /Reintentar/ }).click();
await view.locator("[data-real-estate-totals]").waitFor();
check("una falla se puede reintentar", true);
check("sin errores en pantalla", errors.length === 0, errors);
await sql.end();
await browser.close();
console.log(failures ? `\n${failures} fallas` : "\nTodo en orden");
process.exit(failures ? 1 : 0);

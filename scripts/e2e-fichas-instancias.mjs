/**
 * E2E de las fichas que se corrigen tocando el texto, de entrar a otro negocio
 * de la instancia y de borrar registros que ya no sirven.
 *
 * Necesita una base local, DATABASE_URL y ALLOW_SIGNUP=true. SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-fichas-instancias solo puede ejecutarse contra localhost y una base local");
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
  const owner = await person(`dueno-${run}@e2e.test`, iphone);
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name: "Dueño" });
  await owner.call("/api/auth/organization", "POST", { name: `Principal ${run}` });
  const [{ id: home }] = await sql`select m.organization_id as id from member m join "user" u on u.id = m.user_id where u.email = ${owner.email}`;
  // El negocio más antiguo opera la instancia: otro recorrido pudo crear cuentas antes.
  await sql`update organization set created_at = '2001-01-01' where id = ${home}`;
  const page = await owner.context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = (name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
  const field = (label, scope = page) => scope.locator(`[data-inline-field="${label}"]`).first();
  /** Toca el dato, escribe y sale del campo, como en el teléfono. */
  const edit = async (label, value, url) => {
    await field(label).getByRole("button").tap();
    const saved = page.waitForResponse((res) => res.url().includes(url) && res.request().method() === "PATCH");
    await field(label).locator("input, textarea").fill(value);
    await field(label).locator("input, textarea").blur();
    return (await saved).status();
  };
  const choose = async (label, option, url) => {
    const saved = page.waitForResponse((res) => res.url().includes(url) && res.request().method() === "PATCH");
    await field(label).locator("select").selectOption(option);
    return (await saved).status();
  };

  console.log("== Ficha de prospecto ==");
  const { contact } = await owner.must("/api/contacts", "POST", { name: "Ana Prueba", phone: "6641230001" });
  const read = async () => (await owner.must(`/api/contacts/${contact.id}`));
  await page.goto("/prospectos");
  await page.getByText("Ana Prueba").first().tap();
  await page.locator("[data-contact-record]").waitFor();
  check("ya no hay botón de editar", (await page.getByRole("dialog").getByRole("button", { name: /^Editar (prospecto|cliente)$/ }).count()) === 0);
  check("los datos se tocan sin lápiz a la vista", (await page.locator("[data-contact-record] [data-inline-field] .lucide-pencil").count()) === 0);
  check("cada dato va arriba de su nombre, en su tarjeta", await field("Teléfono").evaluate((el) => el.querySelector("[data-field-value]").getBoundingClientRect().top < el.querySelector("label").getBoundingClientRect().top));
  check("el correo se guarda al salir del campo", (await edit("Correo", "ana@e2e.test", "/api/contacts/")) === 200 && (await read()).contact.ficha.email === "ana@e2e.test");
  check("el monto acepta comas", (await edit("Monto", "1,200,000", "/api/contacts/")) === 200 && (await read()).contact.amountCents === 120_000_000, (await read()).contact.amountCents);
  check("y se lee 1,200,000.00", await field("Monto").getByText("1,200,000.00").waitFor().then(() => true, () => false));
  const stages = (await owner.must("/api/pipeline/stages?pipeline=prospectos")).stages;
  check("la etapa se elige ahí mismo", (await choose("Etapa", stages[1].id, "/api/contacts/")) === 200 && (await read()).stage.id === stages[1].id, (await read()).stage);
  check("la prioridad también", (await choose("Prioridad", "alta", "/api/contacts/")) === 200 && (await read()).contact.priority === "alta");
  check("el medio guarda la red social", (await choose("Medio de contacto", "red_social:instagram", "/api/contacts/")) === 200 && (await read()).contact.mediumDetail === "instagram");
  const actions = page.locator(".panel-actions");
  const rows = await actions.locator("button").evaluateAll((all) => new Set(all.map((el) => Math.round(el.getBoundingClientRect().top))).size);
  check("los botones de la ficha caben en un renglón", rows === 1, rows);
  await field("Nombre").getByRole("button").tap();
  check("al escribir desaparecen y el campo queda completo a la vista", !(await actions.isVisible()) && await field("Nombre").locator("input").evaluate((el) => {
    const box = el.getBoundingClientRect();
    return document.elementFromPoint(box.left + 20, box.bottom - 4) === el;
  }));
  await shot("ficha-escribiendo");
  await field("Nombre").locator("input").fill("");
  await field("Nombre").locator("input").blur();
  check("un nombre vacío no se guarda", await field("Nombre").getByText("no puede quedar vacío").isVisible() && (await read()).contact.name === "Ana Prueba");
  await field("Nombre").locator("input").press("Escape");
  check("Escape deja el dato como estaba y no cierra la ficha", await field("Nombre").getByText("Ana Prueba").isVisible());
  check("al terminar regresan", await actions.waitFor().then(() => true, () => false));
  await page.route("**/api/contacts/*", (route) => (route.request().method() === "PATCH" ? route.abort() : route.continue()));
  await field("Teléfono").getByRole("button").tap();
  await field("Teléfono").locator("input").fill("6649998877");
  await field("Teléfono").locator("input").blur();
  check("sin conexión avisa y conserva lo escrito", await field("Teléfono").getByRole("alert").waitFor().then(() => true, () => false) && (await field("Teléfono").locator("input").inputValue()) === "6649998877");
  await page.unroute("**/api/contacts/*");
  await field("Teléfono").locator("input").press("Escape");
  await shot("ficha-prospecto");

  console.log("== Proveedor, proyecto y propiedad ==");
  const { supplier } = await owner.must("/api/suppliers", "POST", { name: "Luis Proveedor" });
  await page.goto("/suppliers");
  await page.getByText("Luis Proveedor").first().tap();
  await page.locator("[data-supplier-record]").waitFor();
  check("proveedor: teléfono", (await edit("Teléfono", "6647474338", "/api/suppliers/")) === 200 && (await owner.must(`/api/suppliers/${supplier.id}`)).supplier.phone === "6647474338");
  check("proveedor: aparece «Llamar»", await page.getByRole("link", { name: "Llamar" }).waitFor().then(() => true, () => false));
  await shot("ficha-proveedor");

  const { projectId } = await owner.must("/api/projects", "POST", { name: "Proyecto Uno" });
  await page.goto(`/projects?projectId=${projectId}`);
  await page.locator("[data-project-record]").waitFor();
  check("proyecto: nombre", (await edit("Nombre", "Proyecto Dos", "/api/projects/")) === 200);
  check("proyecto: prioridad", (await choose("Prioridad", "alta", "/api/projects/")) === 200);
  await shot("ficha-proyecto");

  const { product } = await owner.must("/api/catalog", "POST", { name: "Casa Uno", tipo: "inmueble", price: 100_000_000, description: "Texto uno", caracteristicas: { Propietario: "Pepe", Recámaras: "3" } });
  const property = async () => (await owner.must(`/api/catalog/${product.id}`)).product;
  await page.goto("/catalog");
  // Recién cargada, la pantalla puede ignorar el primer toque.
  for (let i = 0; i < 20 && !(await field("Precio").isVisible()); i++) {
    await page.getByRole("button", { name: "Ver ficha de Casa Uno" }).getByText("Casa Uno", { exact: true }).first().tap({ timeout: 2_000 }).catch(() => undefined);
    await page.waitForTimeout(300);
  }
  await field("Precio").waitFor();
  check("propiedad: precio", (await edit("Precio", "1,700,000", "/api/catalog/")) === 200 && (await property()).price === 170_000_000, (await property()).price);
  check("propiedad: cambiar una característica conserva las demás", (await edit("Propietario", "María", "/api/catalog/")) === 200 && (await property()).caracteristicas.Propietario === "María" && (await property()).caracteristicas["Recámaras"] === "3", (await property()).caracteristicas);
  await shot("ficha-propiedad");

  console.log("== Entrar a otra instancia ==");
  await owner.must("/api/settings/clients", "POST", { businessName: "Honeycat", name: "Clienta", email: `clienta-${run}@e2e.test`, password: PASSWORD });
  const client = await person(`clienta-${run}@e2e.test`);
  await client.must("/api/auth/sign-in/email", "POST", { email: client.email, password: PASSWORD });
  const secret = (await client.must("/api/contacts", "POST", { name: "Cliente de Honeycat", phone: "6640000001" })).contact;
  const honeycat = (await client.must("/api/settings/organizations")).organizations[0].id;
  check("antes de entrar no se ven sus datos", (await owner.call(`/api/contacts/${secret.id}`)).status === 404);
  await page.goto("/settings/saas");
  await page.getByRole("button", { name: "Abrir Honeycat" }).tap();
  await page.getByRole("button", { name: "Entrar", exact: true }).tap();
  await page.waitForURL("**/inicio");
  const banner = page.locator("[data-visiting-business]");
  await banner.getByText("Honeycat").waitFor();
  check("con un toque entra y la pantalla dice dónde está", true);
  await shot("dentro-de-instancia");
  await page.goto("/prospectos");
  await page.getByText("Cliente de Honeycat").first().tap();
  check("edita un dato de esa instancia", (await edit("Correo", "nuevo@e2e.test", "/api/contacts/")) === 200 && (await client.must(`/api/contacts/${secret.id}`)).contact.ficha.email === "nuevo@e2e.test");
  check("dentro no ve los datos de la principal", (await owner.call(`/api/contacts/${contact.id}`)).status === 404);
  check("no queda como miembro del cliente", (await client.must("/api/members")).members.length === 1);
  const [entry] = await sql`select actor_email, target_organization_id from instance_admin_audit where action = 'organization.enter'`;
  check("la entrada queda registrada", entry?.actor_email === owner.email && entry.target_organization_id === honeycat, entry);
  await page.goto("/inicio");
  await banner.getByRole("button", { name: "Volver a mi negocio" }).tap();
  await banner.waitFor({ state: "detached" });
  check("con un toque regresa a la principal", (await owner.call(`/api/contacts/${contact.id}`)).status === 200);

  check("un propietario cliente no entra a otra instancia", (await client.call("/api/settings/organizations", "POST", { organizationId: home })).status === 403);
  check("ni la ve en su lista", (await client.must("/api/settings/organizations")).organizations.length === 1);
  await sql`update session set active_organization_id = ${home} where user_id = (select id from "user" where email = ${client.email})`;
  check("ni forzando su sesión", (await client.call(`/api/contacts/${contact.id}`)).status === 404 && (await client.call(`/api/contacts/${secret.id}`)).status === 200);
  await owner.must("/api/settings/team", "POST", { name: "Admin", email: `admin-${run}@e2e.test`, password: PASSWORD, role: "admin" });
  const admin = await person(`admin-${run}@e2e.test`);
  await admin.must("/api/auth/sign-in/email", "POST", { email: admin.email, password: PASSWORD });
  check("un administrador de la principal tampoco", (await admin.call("/api/settings/organizations", "POST", { organizationId: honeycat })).status === 403);

  console.log("== Borrar lo que estorba ==");
  for (const n of [1, 2, 3]) {
    await sql`insert into inbound_webhook_event ${sql({ id: `whev_${run}${n}`, organization_id: home, provider: "meta", idempotency_key: `k${run}${n}`, event_type: "messages", status: "failed", attempts: 8 })}`;
  }
  const failed = async () => (await sql`select count(*)::int as n from inbound_webhook_event where status = 'failed'`)[0].n;
  check("solo el operador borra fallidos", (await client.call("/api/admin/operations", "POST", { action: "discard_failed_webhook", organizationId: home, eventId: `whev_${run}1`, confirmation: "DESCARTAR" })).status === 403 && await failed() === 3);
  await page.goto("/settings/performance");
  const broken = page.locator("[data-failed-webhooks]");
  await broken.getByRole("button", { name: "Borrar" }).first().tap();
  await page.getByRole("alertdialog").getByRole("button", { name: "Borrar" }).tap();
  await page.getByText("1 borrados.").waitFor();
  check("se borra un mensaje fallido", await failed() === 2, await failed());
  await page.getByRole("button", { name: "Borrar todos" }).tap();
  await page.getByRole("alertdialog").getByRole("button", { name: "Borrar" }).tap();
  await page.getByText("2 borrados.").waitFor();
  check("y todos de una vez", await failed() === 0);
  const activity = page.locator("[data-operator-activity]");
  await activity.scrollIntoViewIfNeeded();
  await shot("actividad");
  await page.getByRole("button", { name: "Vaciar registro" }).tap();
  await page.getByRole("alertdialog").getByRole("button", { name: "Vaciar registro" }).tap();
  await page.getByText("Registro vacío.").waitFor();
  const left = (await sql`select action from instance_admin_audit order by created_at`).map((row) => row.action);
  check("el registro se vacía, menos las entradas a otros negocios", left.join() === "organization.enter,activity.clear", left);

  await owner.must(`/api/contacts/${contact.id}`, "DELETE");
  const gone = await owner.call("/api/admin/data-leftovers", "POST", { action: "delete", confirmation: "BORRAR", target: { kind: "rows", category: "contacts", ids: [contact.id] } });
  check("lo eliminado se borra sin respaldo externo y deja copia de 7 días", gone.status === 200 && Boolean(gone.json.backupUrl), gone);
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

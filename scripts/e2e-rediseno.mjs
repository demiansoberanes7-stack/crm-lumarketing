/**
 * Lo que cambió con el rediseño: «Agregar» a la vista en el teléfono, clientes
 * y prospectos en lista, tareas por día con casilla y los pendientes de Inicio.
 * Requiere una base de pruebas VACÍA, ALLOW_SIGNUP=true y AGENDA=on.
 */
import { chromium } from "playwright";
import postgres from "postgres";
import { sinAccesosRapidos } from "./lib/accesos-rapidos.mjs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS;
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo contra localhost");
let failures = 0;
const check = (name, ok, details) => {
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok || details === undefined ? "" : ` → ${JSON.stringify(details)}`}`);
};
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => undefined });
const query = async (text, values = []) => [...(await sql.unsafe(text, values))];

const PASSWORD = "clave-de-prueba-1";
async function account(email, name, signIn = false) {
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await sinAccesosRapidos(context);
  const call = async (path, method = "GET", body) => {
    const res = await context.request.fetch(path, { method, data: body, headers: { origin: BASE } });
    const data = await res.json().catch(() => null);
    if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${JSON.stringify(data)}`);
    return data;
  };
  await call(`/api/auth/sign-${signIn ? "in" : "up"}/email`, "POST", { email, password: PASSWORD, ...(signIn ? {} : { name }) });
  if (!signIn) await call("/api/auth/organization", "POST", { name: `${name} ${Date.now().toString(36)}` }).catch(() => null);
  return { context, call };
}
const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T12:00:00.000Z`;
};

try {
  const owner = await account("duena@rediseno.test", "Dueña Rediseño");
  const [me] = await query(`select u.id, m.organization_id as org from "user" u join member m on m.user_id = u.id where u.email = 'duena@rediseno.test'`);
  const { contact } = await owner.call("/api/contacts", "POST", { name: "Ana Prueba", phone: "5216641110001", isCustomer: false });
  await owner.call("/api/contacts", "POST", { name: "Leo Prueba con un nombre bastante largo para la pantalla", phone: "5216641110002", isCustomer: true, email: "leo@ejemplo.test" });
  await owner.call("/api/tareas", "POST", { title: "Pedir documentos", dueDate: day(-2), assigneeId: me.id, prioridad: "alta" });
  await owner.call("/api/tareas", "POST", { title: "Llamar hoy", dueDate: day(0), assigneeId: me.id });
  await owner.call("/api/tareas", "POST", { title: "Renovar anuncio", dueDate: day(5), assigneeId: me.id });
  await query(`insert into conversation (id, organization_id, contact_id, channel, last_message_at) values ('cv_red', $1, $2, 'whatsapp', now()) on conflict do nothing`, [me.org, contact.id]);
  const [chat] = await query(`select id from conversation where organization_id = $1 and contact_id = $2 limit 1`, [me.org, contact.id]);
  await query(`insert into message (id, organization_id, conversation_id, direction, type, text, status) values ('ms_red', $1, $2, 'in', 'text', '¿Sigue disponible?', 'delivered')`, [me.org, chat.id]);
  await query(`insert into charge (id, organization_id, contact_id, concept, total_amount, paid_amount, due_date, status) values ('ch_red', $1, $2, 'Renta', 1250000, 250000, now() - interval '3 days', 'parcial')`, [me.org, contact.id]);

  // Otro negocio con lo mismo: nada de aquello debe cruzarse.
  const other = await account("otro@rediseno.test", "Otro Negocio");
  check("otro negocio no ve estos pendientes", (await other.call("/api/inicio/pendientes")).items.length === 0);

  await owner.call("/api/settings/team", "POST", { name: "Aldo Asesor", email: "asesor@rediseno.test", password: PASSWORD, role: "member" });
  const member = await account("asesor@rediseno.test", "Aldo Asesor", true);
  const advisor = await member.call("/api/inicio/pendientes");
  check("un asesor no ve chats, tareas ni cobros ajenos", advisor.items.length === 0, advisor.items.map((item) => item.kind));

  const { items } = await owner.call("/api/inicio/pendientes");
  check("Inicio junta chat, tareas y cobro", ["chat", "tarea", "tarea", "cobro"].every((kind, i) => items[i]?.kind === kind), items.map((item) => item.kind));
  check("el cobro dice lo que falta", items.at(-1)?.cents === 1000000, items.at(-1)?.cents);

  const page = await owner.context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const shot = (name) => SHOTS && page.screenshot({ path: `${SHOTS}/r-${name}.png` });

  await page.goto("/inicio");
  await page.locator("[data-pending]").waitFor();
  check("los pendientes se ven en Inicio", (await page.locator("[data-pending] li").count()) === 4 && (await fits()));
  await shot("inicio");
  await page.getByRole("link", { name: /Contestar a Ana Prueba/ }).tap();
  await page.waitForURL(/\/inbox\?contact=/);
  check("tocar un pendiente lleva a resolverlo", true);

  await page.goto("/tareas");
  const group = (id) => page.locator(`[data-task-group="${id}"]`);
  await group("atrasadas").waitFor();
  check("las tareas van por día", (await group("atrasadas").getByText("Pedir documentos").count()) === 1 && (await group("hoy").getByText("Llamar hoy").count()) === 1 && (await group("despues").getByText("Renovar anuncio").count()) === 1);
  await shot("tareas");
  await page.getByRole("checkbox", { name: "Terminar «Llamar hoy»" }).tap();
  await group("terminadas").getByText("Llamar hoy").waitFor();
  check("la casilla termina la tarea", true);
  await page.getByRole("checkbox", { name: "Volver a abrir «Llamar hoy»" }).tap();
  await group("hoy").getByText("Llamar hoy").waitFor();
  check("y la vuelve a abrir", true);

  for (const [path, name, singular] of [["/prospectos", "Ana Prueba", "prospecto"], ["/contacts", "Leo Prueba", "cliente"]]) {
    await page.goto(path);
    const row = page.getByRole("button", { name: new RegExp(`Ver ficha de ${name}`) });
    await row.waitFor();
    const add = page.getByRole("button", { name: `Agregar ${singular}` }).first();
    const box = await add.boundingBox();
    check(`${path}: «Agregar» está junto al título sin abrir opciones`, box && box.y < 130 && box.height >= 44, box);
    check(`${path}: la lista es compacta y cabe`, (await row.boundingBox()).height < 130 && (await fits()), await row.boundingBox());
    await shot(singular);
    const [up, down] = [await page.getByRole("button", { name: "Importar" }).boundingBox(), await page.getByRole("button", { name: "Exportar" }).boundingBox()];
    check(`${path}: importar y exportar van junto a «Agregar», sin «Opciones»`, [up, down].every((side) => side && Math.abs(side.y - box.y) < 4 && side.x + side.width <= box.x) && (await page.locator("[data-phone-toggle]:visible").count()) === 0 && (await fits()), { up, down, box });
  }
  await page.goto("/prospectos");
  await page.getByRole("button", { name: "Acciones de Ana Prueba" }).tap();
  await page.getByRole("button", { name: "Convertir a cliente" }).tap();
  await page.getByText("ya está en Clientes").waitFor();
  check("en el teléfono se convierte desde «···»", true);

  await page.getByRole("button", { name: /^Notificaciones/ }).first().tap();
  await page.getByRole("link", { name: "Ver todas" }).waitFor();
  check("la campana abre su ventana sin salir de la pantalla", page.url().endsWith("/prospectos") && (await fits()));
  await shot("campana");

  for (const [who, screen, sections] of [["la dueña", page, /settings\/connections/], ["un asesor", await member.context.newPage(), /settings\/(cuenta|google)/]]) {
    await screen.goto("/tareas");
    await screen.getByRole("button", { name: "Abrir menú de navegación" }).tap();
    const block = screen.getByRole("button", { name: /^Cuenta y avatar de/ });
    await block.waitFor();
    await screen.waitForTimeout(400);
    check(`${who}: Ajustes ya no está en la lista del menú`, (await screen.locator('aside nav a[href="/settings"]').count()) === 0);
    await block.tap();
    await screen.getByRole("link", { name: "Ajustes", exact: true }).tap();
    await screen.waitForURL(sections);
    await screen.getByLabel("Sección de Ajustes").selectOption("Mi cuenta");
    await screen.getByText("Cambiar contraseña").first().waitFor();
    check(`${who}: la contraseña se cambia desde Ajustes`, screen.url().endsWith("/settings/cuenta"));
  }
  await shot("ajustes-cuenta");

  await page.goto("/modulo-insumos");
  await page.getByRole("tab", { name: "Elaboración" }).tap();
  check("Insumos va por pestañas", (await page.getByText("Elaboración por unidad").isVisible()) && !(await page.getByText("Catálogo de insumos").isVisible()));

  for (const path of ["/catalog", "/quotes", "/bookings", "/projects", "/hojas", "/balance", "/pipeline", "/suppliers", "/expedientes", "/branches", "/volantes", "/ofertas", "/contratos", "/segmentos", "/inbox", "/dashboard", "/broadcasts", "/automations", "/notificaciones"]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.locator("main h1, main h2").first().waitFor().catch(() => null);
    await page.waitForTimeout(900);
    check(`${path} cabe en el teléfono`, await fits());
    await shot(path.slice(1));
  }
  check("sin errores de JavaScript", errors.length === 0, errors);
} catch (error) {
  check("la prueba terminó", false, String(error?.stack ?? error));
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

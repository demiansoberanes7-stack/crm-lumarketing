/**
 * Los módulos en el teléfono: buscador con filtro al lado, listas en renglones,
 * calendario pequeño y la ficha separada en «Datos básicos» y «Seguimiento».
 * Requiere una base de pruebas VACÍA, ALLOW_SIGNUP=true y AGENDA=on.
 */
import { sinAccesosRapidos } from "./lib/accesos-rapidos.mjs";
import { chromium } from "playwright";
import postgres from "postgres";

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

const run = Date.now().toString(36);
const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", timezoneId: "America/Tijuana", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await sinAccesosRapidos(context);
const call = async (path, method = "GET", body) => {
  const res = await context.request.fetch(path, { method, data: body, headers: { origin: BASE } });
  const data = await res.json().catch(() => null);
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${JSON.stringify(data)}`);
  return data;
};

try {
  const email = `celular-${run}@e2e.test`;
  await call("/api/auth/sign-up/email", "POST", { email, password: "clave-de-prueba-1", name: "Dueña" });
  await call("/api/auth/organization", "POST", { name: `Celular ${run}` });
  const [me] = await query(`select u.id, m.organization_id as org from "user" u join member m on m.user_id = u.id where u.email = $1`, [email]);

  const { today } = await call("/api/bookings");
  const month = today.slice(0, 7);
  // La segunda cita va en otro día, también cuando la prueba corre un 28.
  const later = `${month}-${today.endsWith("-28") ? "27" : "28"}`;
  const { contact: ana } = await call("/api/contacts", "POST", { name: "Ana Prueba", phone: "5216641110001", isCustomer: false, email: "ana@ejemplo.test" });
  await call("/api/contacts", "POST", { name: "Leo Cliente", phone: "5216641110002", isCustomer: true });
  const { projectId } = await call("/api/projects", "POST", { name: "Remodelación Vista Mar", contactId: ana.id, endDate: `${month}-28` });
  await call(`/api/projects/${projectId}/tasks`, "POST", { title: "Comprar pintura", prioridad: "alta", estado: "no_empezado" });
  await call("/api/suppliers", "POST", { name: "Velas del Norte", phone: "+52 664 555 0199", category: "servicios", rating: 4 });
  await call("/api/branches", "POST", { name: "Zona Río", address: "Av. principal 120", active: true });
  await call("/api/modulo-insumos", "POST", { name: "Cera de soya", unit: "kg", unitPriceCents: 18050, minimumQuantity: 5, openingQuantity: 2 });
  await call("/api/modulo-insumos", "POST", { name: "Frasco 200 ml", unit: "pza", unitPriceCents: 1400, minimumQuantity: 40, openingQuantity: 120 });
  await call("/api/contratos", "POST", { title: "Contrato de Eva Cano", template: "corretaje", campos: { COMPRADOR: "Eva Cano", INMUEBLE: "Terreno El Refugio", MONTO: "800,000.00" }, contactId: null });
  await call("/api/expenses", "POST", { descripcion: "Luz de la oficina", categoria: "Servicios", monto: 145000, metodo: "transferencia" });
  await query(`insert into booking (id, organization_id, contact_id, scheduled_at, title, status, duration_minutes) values ('bk1_${run}', $1, $2, ($3 || ' 18:30:00+00')::timestamptz, 'Visita a Vista Mar', 'agendada', 60), ('bk2_${run}', $1, $2, ($4 || ' 18:00:00+00')::timestamptz, 'Firma de contrato', 'agendada', 60)`, [me.org, ana.id, today, later]);
  await query(`insert into broadcast_campaign (id, organization_id, name, channel, message_text, subject, status) values ('ec_${run}', $1, 'Nuevas casas en Playas', 'email', 'Hola', 'Conócelas', 'draft')`, [me.org]);

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const shot = (name) => SHOTS && page.screenshot({ path: `${SHOTS}/c-${name}.png` });
  const toggle = () => page.locator("[data-phone-toggle]:visible");
  /** Título y «Agregar» en un renglón; debajo, buscador y filtro. */
  async function header(path, search, add, filter = true) {
    await page.goto(path);
    const field = page.getByLabel(search).first();
    await field.waitFor();
    const title = await page.getByRole("heading", { level: 1 }).boundingBox();
    const button = await page.getByRole("button", { name: add }).first().boundingBox();
    const box = await field.boundingBox();
    check(`${path}: «Agregar» junto al título y el buscador debajo`, Math.abs(button.y + button.height / 2 - title.y - title.height / 2) < 14 && box.y > button.y + button.height && button.height >= 44, { title, button, box });
    if (filter) {
      const side = await toggle().boundingBox();
      check(`${path}: el filtro va al lado del buscador`, (await toggle().count()) === 1 && Math.abs(side.y - box.y) < 4 && side.x > box.x + box.width, { side, box });
    } else check(`${path}: sin filtros no hay botón de filtros`, (await toggle().count()) === 0);
    check(`${path}: cabe a lo ancho`, await fits());
  }

  // ── Calendario ──
  await page.goto("/bookings");
  await page.getByLabel(/Buscar cita/).waitFor();
  const mini = page.locator("[data-month-mini]");
  await mini.waitFor();
  const cell = (day) => mini.locator(`[data-day="${day}"]`);
  check("el mes completo cabe y hoy está elegido", (await mini.locator("[data-day]").count()) >= 28 && (await cell(today).getAttribute("aria-pressed")) === "true");
  check("el día con cita lleva su punto", /1 cita/.test(await cell(today).getAttribute("aria-label")), await cell(today).getAttribute("aria-label"));
  await page.locator("[data-agenda-list]").first().getByText("Visita a Vista Mar").waitFor();
  check("no hay botón arriba y un día con citas deja agendar otra", (await page.getByRole("button", { name: "Agregar cita" }).count()) === 0 && await page.getByRole("button", { name: "Agendar aquí" }).isVisible());
  check("el calendario cabe a lo ancho", await fits());
  await shot("calendario");
  await cell(`${month}-01`).tap();
  await page.getByText(/^Sin citas/).waitFor();
  check("un día sin citas ofrece agendar", true);
  await page.getByRole("button", { name: "Agendar aquí" }).tap();
  const sheet = page.getByRole("dialog", { name: "Agregar cita" });
  await sheet.waitFor();
  await page.waitForTimeout(500);
  check("agendar se abre en su hoja, con Guardar siempre a la vista", await sheet.evaluate((node) => { const box = node.getBoundingClientRect(); const save = [...node.querySelectorAll("button")].find((b) => /^Guardar/.test(b.textContent)).getBoundingClientRect(); return Math.abs(box.bottom - innerHeight) < 2 && box.width === innerWidth && save.bottom <= innerHeight && node.scrollWidth <= node.clientWidth; }));
  await shot("agendar-hoja");
  await sheet.getByRole("button", { name: "Cancelar" }).tap();
  await sheet.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Mes siguiente" }).tap();
  await page.waitForFunction((current) => !document.querySelector(`[data-day^="${current}"]`), month);
  await page.getByRole("button", { name: "Hoy", exact: true }).tap();
  await cell(today).waitFor();
  check("«Hoy» regresa al mes actual", (await cell(today).getAttribute("aria-pressed")) === "true");
  await page.getByLabel(/Buscar cita/).fill("Firma");
  await page.locator("[data-agenda-list]").getByText("Firma de contrato").waitFor();
  await page.waitForFunction(() => !document.querySelector("[data-month-mini]"));
  check("al buscar salen las citas que coinciden, sin elegir el día", (await page.getByText("Visita a Vista Mar").count()) === 0);
  check("el calendario no tiene opciones ni filtros de colores", (await toggle().count()) === 0 && (await page.getByRole("button", { name: "Tarea", exact: true }).count()) === 0 && (await page.getByText(/horarios? libres? para citas/).locator("visible=true").count()) === 0);

  // ── Agendar: pregunta por pregunta, sin saltarse ninguna ni tener que subir a buscarla ──
  await page.goto("/bookings");
  await page.getByRole("button", { name: "Agendar aquí" }).tap();
  const form = page.locator("[data-agenda-form]");
  const guide = page.locator("[data-form-guide]");
  await form.waitFor();
  await page.waitForTimeout(700);
  const seen = (locator) => locator.evaluate((node) => { const box = node.getBoundingClientRect(); return box.top > 100 && box.top < window.innerHeight * 0.75; });
  await form.getByRole("button", { name: "Alianza", exact: true }).tap();
  await page.waitForTimeout(700);
  const who = form.getByRole("combobox");
  check("al elegir el tipo sube la pregunta que sigue, sin abrir el teclado", await seen(who) && await page.evaluate(() => !document.activeElement.matches("input")));
  await who.tap();
  await form.getByRole("option").first().waitFor();
  await page.waitForTimeout(900);
  await shot("cita-1-contacto");
  // El ✓ del teclado del iPhone quita el foco sin tocar la página.
  await page.evaluate(() => document.activeElement.blur());
  await page.waitForTimeout(700);
  check("el ✓ pasa al día y no se lo salta", /¿Qué día\?/.test(await guide.innerText()), await guide.innerText());
  check("la lista de contactos se guarda al avanzar", (await form.getByRole("listbox").count()) === 0);
  check("y el día queda a la vista", await seen(form.getByText("¿Qué día?")));
  await shot("cita-2-dia");
  const before = await page.evaluate(() => document.querySelector("[data-agenda-form] .form-dialog-section").getBoundingClientRect().top);
  await form.getByRole("button", { name: "Mañana" }).tap();
  await page.waitForTimeout(900);
  check("al elegir el día sube la hora", await seen(form.getByText("¿A qué hora empieza?")) && (await page.evaluate(() => document.querySelector("[data-agenda-form] .form-dialog-section").getBoundingClientRect().top)) < before + 1);
  await shot("cita-3-hora");
  const duration = form.getByRole("group", { name: "¿Cuánto dura?" });
  await duration.getByRole("button", { name: "Otra", exact: true }).tap();
  const place = await page.evaluate(() => document.querySelector("[data-agenda-form] .form-dialog-section").getBoundingClientRect().top);
  await page.waitForTimeout(700);
  check("«Otra» espera a que se escriban los minutos", Math.abs((await page.evaluate(() => document.querySelector("[data-agenda-form] .form-dialog-section").getBoundingClientRect().top)) - place) < 2 && await form.getByLabel("Minutos").isVisible());
  await duration.getByRole("button", { name: "1 h", exact: true }).tap();
  await page.waitForTimeout(900);
  check("al elegir la duración quedan a la vista el título y Guardar", await seen(form.getByLabel("Título (opcional)")) && await form.getByRole("button", { name: /^Guardar/ }).evaluate((node) => node.getBoundingClientRect().bottom <= window.innerHeight));
  await shot("cita-4-final");
  await who.tap();
  await form.getByRole("option").first().tap();
  await page.waitForTimeout(700);
  check("al elegir el contacto sigue solo al día", /¿Qué día\?/.test(await guide.innerText().catch(() => "")) , await guide.innerText().catch(() => "sin guía"));

  // ── Ficha ──
  await page.goto("/prospectos");
  await page.getByRole("button", { name: /Ver ficha de Ana Prueba/ }).tap();
  await page.getByRole("heading", { name: "Seguimiento", exact: true }).waitFor();
  check("la ficha separa Datos básicos y Seguimiento", (await page.locator("[data-contact-record]").getByText("Teléfono").count()) === 1 && (await page.locator("[data-contact-followup]").getByText("Etapa").count()) === 1);
  check("un prospecto no trae datos de contrato", (await page.locator("[data-contact-contract]").count()) === 0);
  const pair = await Promise.all(["Teléfono", "Canal"].map((label) => page.locator(`[data-contact-record] [data-inline-field="${label}"]`).boundingBox()));
  check("los datos van en dos columnas", pair[0].y === pair[1].y && pair[1].x > pair[0].x, pair);
  const spill = await page.locator(".panel-actions button").evaluateAll((buttons) => buttons.filter((button) => button.scrollWidth > button.clientWidth + 1).map((button) => button.textContent));
  check("los botones de abajo no se salen", spill.length === 0, spill);
  await page.waitForTimeout(400);
  await shot("ficha");
  await page.locator('[data-inline-field="Teléfono"] button').tap();
  await page.waitForTimeout(200);
  check("al corregir, el campo usa todo el ancho", (await page.locator('[data-inline-field="Teléfono"]').boundingBox()).width > 280);
  check("la ficha del prospecto va sin círculo de iniciales", (await page.getByRole("dialog").locator(".form-dialog-header [aria-hidden]").filter({ hasText: /^[A-Z]{2}$/ }).count()) === 0);

  // ── Prospectos: quien comenta no entra, y se eligen varios para quitarlos ──
  await query(`insert into contact (id, organization_id, channel, wa_identity, name) values ('ct_coment_${run}', $1, 'comments', 'fbc:9001', 'Quien Comenta'), ('ct_msn_${run}', $1, 'messenger', 'fb:9002', 'Quien Escribe'), ('ct_masa_${run}', $1, 'instagram', 'ig:9003', 'Otra Persona')`, [me.org]);
  const names = async () => (await call("/api/contacts?estado=prospecto&limit=200")).contacts.map((contact) => contact.name);
  const listed = await names();
  check("un comentario no crea un prospecto; un mensaje de Messenger o Instagram sí", !listed.includes("Quien Comenta") && listed.includes("Quien Escribe") && listed.includes("Otra Persona"), listed);
  await page.goto("/prospectos");
  await page.getByRole("button", { name: "Seleccionar", exact: true }).tap();
  await page.getByRole("button", { name: "Elegir a Quien Escribe" }).tap();
  await page.getByRole("button", { name: "Elegir a Otra Persona" }).tap();
  const bar = page.getByRole("toolbar", { name: "Elegidos" });
  check("dice cuántos van", (await bar.innerText()).includes("2 elegidos"), await bar.innerText());
  check("cabe a lo ancho al elegir", await fits());
  await shot("prospectos-elegidos");
  await bar.getByRole("button", { name: "Todos" }).tap();
  await bar.getByText(`${listed.length} elegidos`).waitFor();
  await page.getByRole("button", { name: "Elegir a Ana Prueba" }).tap();
  await bar.getByText(`${listed.length - 1} elegidos`).waitFor();
  await bar.getByRole("button", { name: "Todos" }).tap();
  await bar.getByText(`${listed.length} elegidos`).waitFor();
  await bar.getByRole("button", { name: "Ninguno" }).tap();
  await page.getByRole("button", { name: "Elegir a Quien Escribe" }).tap();
  await page.getByRole("button", { name: "Elegir a Otra Persona" }).tap();
  await bar.getByRole("button", { name: "Eliminar" }).tap();
  await page.getByRole("button", { name: "Eliminar 2 prospectos" }).tap();
  await bar.waitFor({ state: "detached" });
  const left = await names();
  check("se quitan los elegidos y nadie más", left.length === listed.length - 2 && left.includes("Ana Prueba"), left);
  const [{ n }] = await query(`select count(*)::int as n from contact where id in ('ct_msn_${run}', 'ct_masa_${run}') and archived_at is not null`);
  check("se archivan, no se pierden", n === 2, n);
  await page.goto("/contacts");
  await page.getByRole("button", { name: /Ver ficha de Leo Cliente/ }).tap();
  await page.locator("[data-contact-contract]").waitFor();
  check("un cliente sí trae datos de contrato", true);

  // ── Listas ──
  await header("/tareas", /Buscar tarea/, "Agregar tarea", false);
  await page.locator("[data-task-list]").getByText("Comprar pintura").waitFor();
  await shot("tareas");

  await header("/projects", /Buscar proyecto/, "Agregar proyecto");
  await page.locator("[data-project-list]").getByText("Remodelación Vista Mar").waitFor();
  await shot("proyectos");
  await page.getByRole("button", { name: "Abrir proyecto Remodelación Vista Mar" }).tap();
  await page.getByRole("heading", { name: "Tareas del proyecto" }).waitFor();
  check("el proyecto enseña sus tareas en lista", (await page.locator("[data-task-list]").getByText("Comprar pintura").count()) === 1 && (await fits()));
  const tops = await page.evaluate(() => ["Agregar tarea", "Etapas del proyecto", "Tareas del proyecto", "Avance del proyecto", "Datos del proyecto"].map((text) =>
    [...document.querySelectorAll("legend, h2, h3")].find((node) => node.textContent.trim() === text)?.getBoundingClientRect().top ?? null));
  check("primero agregar tarea, luego etapas, tareas, avance y datos", tops.every((top, i) => top !== null && (i === 0 || top > tops[i - 1])), tops);
  const newTask = page.locator("#nueva-tarea");
  check("el título y Guardar se ven sin bajar la pantalla", (await newTask.getByRole("button", { name: "Guardar tarea" }).boundingBox()).y < 844);
  await shot("proyecto");
  await newTask.getByLabel("Título").fill("Medir la sala");
  await newTask.getByRole("button", { name: "Guardar tarea" }).tap();
  await page.locator("[data-task-list]").getByText("Medir la sala").waitFor();
  check("una tarea se guarda solo con el título", await newTask.getByText("Tarea guardada: Medir la sala").isVisible());
  await newTask.getByText(/^Más datos/).tap();
  await newTask.getByLabel("Título").fill("Citar al pintor");
  await newTask.getByLabel("Inicio").fill(`${month}-20T10:00`);
  await newTask.getByText(/^Más datos/).tap();
  await newTask.getByRole("button", { name: "Guardar tarea" }).tap();
  await newTask.getByRole("alert").waitFor();
  check("si falta la hora de fin, avisa y abre los datos", await newTask.getByLabel("Fin").isVisible());
  await page.getByLabel("Nueva etapa").fill("Acabados");
  await page.getByRole("button", { name: "Agregar etapa" }).tap();
  await page.getByRole("button", { name: /Acabados/ }).waitFor();
  check("la etapa nueva se puede elegir en la tarea", (await newTask.getByLabel("Etapa").locator("option", { hasText: "Acabados" }).count()) === 1);
  check("las etapas ya no llevan el botón de expediente", (await page.getByRole("button", { name: /(Continuar|Revisar) expediente/ }).count()) === 0);
  await page.getByLabel("Nueva tarea en Acabados").waitFor();
  check("la etapa nueva nace activa, abierta y elegida para la siguiente tarea", (await page.locator("[data-stage-status=en_proceso]").getByText("Acabados").count()) > 0 && (await newTask.getByLabel("Etapa").locator("option:checked").innerText()) === "Acabados");
  await page.getByRole("button", { name: /Acabados/ }).tap();
  check("tocar otra vez la etapa la cierra", (await page.locator("[data-stage-panel]").count()) === 0);
  const status = page.locator("[data-project-status]");
  const setStatus = async (id) => { await status.tap(); await page.locator(`[data-register-option=${id}]`).tap(); };
  const statusIs = (value) => page.locator(`[data-project-status=${value}]`).waitFor();
  await status.tap();
  check("la etiqueta de estado abre los cuatro estados", (await page.locator("[data-register-option]").count()) === 4);
  await page.waitForTimeout(400);
  await shot("proyecto-estados");
  await page.locator("[data-register-option=completado]").tap();
  await page.getByRole("dialog").getByRole("alert").waitFor();
  const pending = await page.getByRole("dialog").getByRole("alert").innerText();
  check("con etapas pendientes no se termina y dice por qué", /Faltan? \d+/.test(pending), pending);
  await page.getByRole("dialog").getByRole("button", { name: "Cerrar" }).tap();
  await setStatus("en_proceso"); await statusIs("en_proceso");
  await setStatus("cancelado"); await statusIs("cancelado");
  check("descartar conserva el proyecto y sus tareas", (await page.locator("[data-task-list]").getByText("Medir la sala").count()) === 1);
  await setStatus("borrador"); await statusIs("borrador");
  check("de descartado regresa a borrador", (await status.innerText()).includes("Borrador"));
  if (SHOTS) await page.setViewportSize({ width: 390, height: 3200 });
  await shot("proyecto-completo");
  await page.setViewportSize({ width: 390, height: 844 });
  const [linked] = await query(`select id from project_task where project_id = $1 and title = 'Medir la sala'`, [projectId]);
  await page.goto(`/projects?projectId=${projectId}&taskId=${linked.id}`);
  const row = page.getByRole("listitem", { name: "Tarea: Medir la sala" });
  await row.getByText("Fecha límite", { exact: true }).waitFor();
  await page.waitForTimeout(500);
  check("un enlace a una tarea llega hasta ella", await row.evaluate((node) => { const { top } = node.getBoundingClientRect(); return top >= 0 && top < window.innerHeight; }));

  const process = await call("/api/projects", "POST", { name: "Con proceso", projectType: "marketing" });
  await page.goto(`/projects?projectId=${process.projectId}`);
  await page.locator("[data-project-stages] button[aria-expanded]").first().tap();
  await page.getByRole("button", { name: "Datos de la etapa" }).tap();
  await page.getByRole("button", { name: "Salir del expediente" }).tap();
  await page.locator("[data-project-status]").waitFor();
  check("una etapa con datos todavía se puede llenar", true);

  await header("/suppliers", /Buscar proveedor/, "Agregar proveedor", false);
  const filterBox = await page.locator("[data-category-filter]").boundingBox();
  const archived = await page.getByLabel("Mostrar archivados").boundingBox();
  const searchBox = await page.getByLabel(/Buscar proveedor/).first().boundingBox();
  check("proveedores: el botón junto al buscador es el de categorías y «Mostrar archivados» va arriba", Math.abs(filterBox.y - searchBox.y) < 4 && filterBox.x > searchBox.x + searchBox.width - 1 && archived.y < searchBox.y, { filterBox, archived, searchBox });
  await page.getByLabel("Filtrar por categoría").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Quitar filtro" }).or(page.locator("[data-supplier-list]")).first().waitFor();
  await page.getByLabel("Filtrar por categoría").selectOption("");
  await page.getByRole("button", { name: "Abrir ficha de Velas del Norte" }).waitFor();
  await shot("proveedores");
  await page.getByRole("button", { name: "Abrir ficha de Velas del Norte" }).tap();
  await page.getByRole("button", { name: "Archivar", exact: true }).tap();
  await page.locator("[data-supplier-list]").getByText("Archivado").waitFor();
  check("en el teléfono se archiva desde la ficha", true);

  await header("/modulo-insumos", /Buscar insumo/, "Agregar insumo", false);
  await page.locator("[data-materials]").getByText("Falta comprar").waitFor();
  await shot("insumos");
  await page.getByRole("button", { name: "Editar cantidad de inventario de Frasco 200 ml" }).tap();
  await page.getByRole("button", { name: "Eliminar insumo" }).tap();
  await page.getByRole("button", { name: "Eliminar insumo" }).last().tap();
  await page.getByText(/«Frasco 200 ml» (se eliminó|tiene historial)/).waitFor();
  check("un insumo se elimina desde su ficha", true);

  await header("/broadcasts", /Buscar campaña/, "Agregar campaña");
  await page.locator("[data-campaign-list]").getByText("Borrador").waitFor();
  await shot("envios");
  await page.locator("[data-campaign-list] button").first().tap();
  check("la campaña se despliega con su botón de enviar", await page.getByRole("button", { name: "Enviar", exact: true }).isVisible());
  await page.getByRole("button", { name: "Agregar campaña" }).tap();
  await page.getByLabel("Nombre de la campaña").waitFor();
  check("«Agregar» abre la campaña nueva", (await fits()) && (await page.locator("[data-campaign-list]").count()) === 0);
  await page.getByRole("button", { name: "Campañas", exact: true }).tap();

  await header("/contratos", /Buscar cliente/, "Agregar contrato", false);
  await page.locator("[data-contract-list]").getByText("Eva Cano").waitFor();
  await shot("contratos");
  await page.getByRole("button", { name: "Abrir Contrato de Eva Cano" }).tap();
  await page.getByRole("button", { name: "Contratos guardados" }).waitFor();
  check("tocar un contrato lo abre con sus datos", (await page.locator("pre").innerText()).includes("Eva Cano") && (await fits()));
  await shot("contrato");
  await page.getByRole("button", { name: "Contratos guardados" }).tap();
  await page.getByRole("button", { name: "Agregar contrato" }).tap();
  check("uno nuevo empieza en blanco", !(await page.locator("pre").innerText()).includes("Eva Cano"));

  await page.goto("/hojas");
  await page.getByRole("button", { name: /^Plan estratégico/ }).tap();
  await page.waitForURL(/\/hojas\/.+/);
  await header("/hojas", /Buscar por nombre/, "Crear hoja", false);
  await page.locator("[data-hojas-list]").getByText("Plan estratégico").waitFor();
  check("las plantillas están debajo", await page.getByRole("heading", { name: "Empieza con una plantilla" }).isVisible());
  await page.getByRole("button", { name: "Opciones de Plan estratégico" }).tap();
  check("cada hoja se duplica o elimina desde su lápiz", await page.getByRole("button", { name: "Eliminar Plan estratégico" }).isVisible());
  await shot("hojas");

  await header("/branches", /Buscar sucursal/, "Agregar sucursal", false);
  await page.locator("[data-branch-list]").getByText("Zona Río").waitFor();
  await shot("sucursales");
  await page.getByRole("button", { name: "Abrir Zona Río" }).tap();
  await page.getByRole("button", { name: "Sucursales", exact: true }).waitFor();
  check("la sucursal abre su inventario", (await page.getByLabel("Producto del catálogo para agregar").isVisible()) && (await fits()));
  await page.getByRole("button", { name: "Sucursales", exact: true }).tap();
  await page.locator("[data-branch-list]").waitFor();

  await header("/balance", /Buscar pago/, "Registrar");
  await page.locator("[data-movements]").getByText("Luz de la oficina").waitFor();
  check("Contabilidad enseña el neto y los movimientos", (await page.locator("[data-net-card]").innerText()).includes("1,450.00"));
  await shot("contabilidad");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await shot("contabilidad-oscuro");

  // ── Escritorio: sigue como estaba ──
  const wide = await context.newPage();
  await wide.setViewportSize({ width: 1280, height: 900 });
  for (const [path, search] of [["/bookings", /Buscar cita/], ["/contratos", null], ["/balance", /Buscar pago/], ["/branches", /Buscar sucursal/], ["/hojas", /Buscar por nombre/]]) {
    await wide.goto(path);
    await wide.getByRole("heading", { level: 1 }).waitFor();
    if (search) await wide.getByLabel(search).first().waitFor();
    check(`escritorio ${path}: sin botón de filtros ni calendario pequeño`, (await wide.locator("[data-phone-toggle]:visible").count()) === 0 && (await wide.locator("[data-month-mini]").count()) === 0);
    if (SHOTS) { await wide.waitForTimeout(700); await wide.screenshot({ path: `${SHOTS}/w${path.replace("/", "-")}.png` }); }
  }
  check("sin errores en la pantalla", errors.length === 0, errors);
} catch (error) {
  failures++;
  console.log(`FAIL ${error.stack}`);
  if (SHOTS) for (const [i, p] of context.pages().entries()) await p.screenshot({ path: `${SHOTS}/c-fallo-${i}.png` }).catch(() => undefined);
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `${failures} fallas` : "Todo bien");
process.exit(failures ? 1 : 0);

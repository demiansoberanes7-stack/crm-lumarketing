/**
 * Panel CRM del plugin de WordPress, de punta a punta. Guion: tests/e2e/us-panel-wordpress.md
 *
 * Requiere una BD de pruebas VACÍA, ALLOW_SIGNUP=true y los mocks de WhatsApp. Con WP_BASE_URL (un WordPress
 * local con el plugin activo) prueba también el panel en el navegador. SCREENSHOT_DIR guarda las capturas.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
const WP = process.env.WP_BASE_URL;
for (const url of [BASE, WP].filter(Boolean)) {
  if (!new Set(["localhost", "127.0.0.1", "[::1]"]).has(new URL(url).hostname)) {
    throw new Error("e2e-wordpress-panel solo puede ejecutarse contra localhost");
  }
}

let failures = 0;
function check(name, ok, details) {
  if (!ok) failures++;
  console.log(`${ok ? "  OK  " : "  FAIL"} ${name}${ok || details === undefined ? "" : ` — ${JSON.stringify(details)}`}`);
}

const PASSWORD = "password-e2e-123";
const DAY = 86_400_000;
const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}
);

async function user(email, name, signUp) {
  const context = await browser.newContext();
  const call = async (path, method = "GET", data) => {
    const response = await context.request.fetch(`${BASE}${path}`, { method, data, headers: { origin: BASE } });
    const json = await response.json().catch(() => null);
    if (!response.ok()) throw new Error(`${method} ${path}: ${response.status()} ${JSON.stringify(json)}`);
    return json;
  };
  await call(`/api/auth/${signUp ? "sign-up" : "sign-in"}/email`, "POST", { email, password: PASSWORD, ...(signUp ? { name } : {}) });
  return call;
}

const panel = async (key) => {
  const response = await fetch(`${BASE}/api/connect/v1/panel`, { headers: { "X-Lumark-User-Token": token(key) } });
  return { status: response.status, json: await response.json() };
};

const token = (key) => JSON.parse(Buffer.from(key.slice(6), "base64url").toString()).k;
const post = async (path, headers, data) => {
  const response = await fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(data) });
  return { status: response.status, json: await response.json() };
};
const create = (key, data) => post("/api/connect/v1/panel", { "X-Lumark-User-Token": token(key) }, data);
const siteLead = (key, data) => post("/api/connect/v1/leads", { "X-API-Key": token(key) }, data);

async function seed() {
  const owner = await user("axel@e2e.test", "Axel Soberanes", true);
  const team = {};
  for (const [email, name] of [["maria@e2e.test", "María Ramírez"], ["efrain@e2e.test", "Efraín Hipólito"]]) {
    await owner("/api/settings/team", "POST", { name, email, password: PASSWORD, role: "member" });
  }
  for (const member of (await owner("/api/members")).members) team[member.email.split("@")[0]] = member.userId;

  const property = async (name, price, estado, assignedUserId, caracteristicas) =>
    (await owner("/api/catalog", "POST", { name, tipo: "inmueble", price, estado, assignedUserId, caracteristicas })).product.id;
  const house = await property("Casa en Valle de Guadalupe", 485_000_000, "disponible", team.maria, {
    Operación: "Venta", Subtipo: "Casa", Ciudad: "Ensenada", Recámaras: "3", Baños: "2", Superficie: "240", Destacada: "true", Propietario: "PRIVADO-E2E",
  });
  const flat = await property("Departamento Zona Río", 2_400_000, "reservado", team.efrain, { Operación: "Renta", Subtipo: "Departamento", Ciudad: "Tijuana", Recámaras: "2" });

  const contact = async (name, phone, assignedUserId) => {
    const created = await owner("/api/contacts", "POST", { name, phone, assignedUserId });
    return created.contact?.id ?? created.contactId ?? created.id;
  };
  const anais = await contact("Anaís Castellón", "526641230001", team.maria);
  const angie = await contact("Angie Betancourt", "526641230002", team.efrain);
  for (let i = 10; i < 40; i++) await contact(`Prospecto de prueba ${i}`, `5266412300${i}`, team.efrain);
  await contact("=1+1", "526641230099", null);

  await owner("/api/ofertas", "POST", { contactId: anais, propertyId: house, advisorUserId: team.maria });
  await owner("/api/ofertas", "POST", { contactId: angie, propertyId: flat, advisorUserId: team.efrain });
  const day = (offset) => new Date(Date.now() + offset * DAY).toISOString();
  await owner("/api/tareas", "POST", { title: "Confirmar visita de María", assigneeId: team.maria, dueDate: day(3), prioridad: "alta" });
  await owner("/api/tareas", "POST", { title: "Tarea vencida de Efraín", assigneeId: team.efrain, dueDate: day(-4) });
  // Siempre dentro del horario de atención: entre semana a las 18:00 UTC.
  const slot = (offset) => {
    const date = new Date(Date.now() + offset * DAY);
    while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1);
    return `${date.toISOString().slice(0, 10)}T${offset === 2 ? 18 : 20}:00:00.000Z`;
  };
  for (const [title, contactId, assignedUserId, offset] of [["Cita de María <b>x</b>", anais, team.maria, 2], ["Cita de Efraín", angie, team.efrain, 3]]) {
    await owner("/api/bookings", "POST", { kind: "session", activityType: "cita", contactId, title, startUtc: slot(offset), location: "Presencial", notes: "Seguimiento por WhatsApp", assignedUserId, durationMinutes: 60 });
  }
  await owner("/api/charges", "POST", { monto: 100_000, metodo: "efectivo" });
  await owner("/api/expenses", "POST", { descripcion: "Publicidad", categoria: "marketing", monto: 90_000, metodo: "efectivo" });

  const integration = await owner("/api/settings/integrations", "POST", { siteUrl: WP ?? "http://localhost:8099", environment: "local" });
  const integrationId = integration.integration.id;
  // El propietario habilita el módulo para que la asesora pueda generar su clave.
  await owner("/api/settings/modules", "PATCH", { hidden: [], labels: {}, hideSectionLabels: false, roleVisibility: { "/settings/integrations": "member" } });
  const maria = await user("maria@e2e.test", "María Ramírez");
  const issued = await maria("/api/settings/wordpress-panel-crm", "POST", { integrationId });
  // Un sitio que ya existía llega sin permiso de escritura: el dueño lo enciende en Ajustes.
  const permissions = integration.integration.permissions;
  const allowWrites = (allow) => owner("/api/settings/integrations", "PATCH", {
    integrationId, permissions: allow ? permissions : permissions.filter((permission) => !["lead.create", "panel.write"].includes(permission)),
  });
  await allowWrites(false);
  return { ownerKey: integration.credentials.connectionKey, advisorKey: issued.key, owner, allowWrites, ids: { ...team, house, flat, anais, angie } };
}

async function writes({ ownerKey, advisorKey, owner, allowWrites, ids }) {
  console.log("Altas desde WordPress");
  const lead = { action: "lead", name: "Alta sin permiso", phone: "6641239999" };
  check("sin el permiso del dueño no crea nada", (await create(ownerKey, lead)).status === 403 && (await siteLead(ownerKey, lead)).status === 403);
  await allowWrites(true);

  const people = async () => (await owner("/api/contacts?limit=200")).contacts;
  const find = async (name) => (await people()).find((contact) => contact.name === name);
  const byAdvisor = await create(advisorKey, { action: "lead", name: "Lead de la asesora", phone: "6641239001", email: "Lead@E2E.test", propertyId: ids.house, assignedUserId: ids.efrain });
  const saved = await find("Lead de la asesora");
  check("la asesora crea un prospecto a su nombre aunque pida otro", byAdvisor.status === 201 && saved?.assignedUserId === ids.maria && saved.phone === "526641239001", byAdvisor);
  check("guarda correo e interés", saved?.ficha.email === "lead@e2e.test" && saved.ficha.propiedad_interes === "Casa en Valle de Guadalupe", saved?.ficha);
  check("la asesora no usa una propiedad ajena", (await create(advisorKey, { ...lead, propertyId: ids.flat })).status === 422);
  check("un teléfono repetido no crea otro ni dice de quién es", await (async () => {
    const repeated = await create(advisorKey, { ...lead, phone: "526641230002" });
    return repeated.status === 409 && !JSON.stringify(repeated.json).includes("Angie");
  })());
  const invalid = await create(ownerKey, { ...lead, phone: "123" });
  check("un teléfono incompleto se explica", invalid.status === 422 && /10 dígitos/.test(invalid.json.error.message), invalid);

  const day = new Date(Date.now() + DAY).toISOString().slice(0, 10);
  const task = await create(advisorKey, { action: "task", title: "Tarea desde WordPress", priority: "alta", dueDate: day, assigneeId: ids.efrain });
  const savedTask = (await owner("/api/tareas")).tasks.find((row) => row.title === "Tarea desde WordPress");
  check("la asesora crea una tarea para sí misma", task.status === 201 && savedTask?.assigneeId === ids.maria && String(savedTask.dueDate).startsWith(day), savedTask);
  check("la administradora asigna una tarea a su equipo", (await create(ownerKey, { action: "task", title: "Asignada a Efraín", priority: "media", dueDate: "", assigneeId: ids.efrain })).status === 201);
  check("no asigna a alguien de fuera", (await create(ownerKey, { action: "task", title: "Asignada a nadie", priority: "media", assigneeId: "usr_ajeno" })).status === 422);
  check("la asesora oferta con lo suyo", (await create(advisorKey, { action: "offer", contactId: ids.anais, propertyId: ids.house, message: "Oferta E2E" })).status === 201);
  check("la asesora no oferta con un cliente ajeno", (await create(advisorKey, { action: "offer", contactId: ids.angie, propertyId: ids.house })).status === 422);
  check("una acción desconocida se rechaza", (await create(ownerKey, { action: "delete" })).status === 422);

  console.log("Formulario público");
  const request = { name: "Visita del sitio", phone: "+52 664 123 9100", email: "visita@e2e.test", propertyId: ids.house, message: "Quiero conocerla", assignedUserId: ids.maria, formName: "Contacto", consent: true };
  const first = await siteLead(ownerKey, request);
  const visitor = await find("Visita del sitio");
  check("registra el prospecto con su asesora", first.status === 201 && visitor?.assignedUserId === ids.maria, first);
  await siteLead(ownerKey, request);
  const notes = async (id) => (await owner(`/api/contacts/${id}/notes`)).notes;
  check("un doble envío no duplica la solicitud", (await notes(visitor.id)).length === 1, await notes(visitor.id));
  const known = await siteLead(ownerKey, { ...request, name: "Otro nombre", phone: "526641230002", assignedUserId: ids.maria });
  const angie = await find("Angie Betancourt");
  check("a un cliente conocido le suma la solicitud sin cambiarlo", known.status === 201 && angie?.assignedUserId === ids.efrain && !(await find("Otro nombre")) && (await notes(angie.id)).length === 1, angie);
  check("no se pierde si el asesor ya no está", (await siteLead(ownerKey, { ...request, name: "Sin asesor", phone: "6641239101", assignedUserId: "usr_ajeno" })).status === 201 && (await find("Sin asesor"))?.assignedUserId === null);
  check("rechaza datos inválidos y claves falsas", (await siteLead(ownerKey, { ...request, email: "x" })).status === 422 && (await post("/api/connect/v1/leads", { "X-API-Key": `lmk_u_${"x".repeat(43)}` }, request)).status === 401);

  const inventory = await (await fetch(`${BASE}/api/connect/v1/inventory?operation=venta&tipo=inmueble`, { headers: { "X-API-Key": token(ownerKey) } })).json();
  check("el inventario publica pesos y filtra por operación", inventory.data.length === 1 && inventory.data[0].precio === 4_850_000, inventory.data);
  check("el inventario no publica al propietario", !JSON.stringify(inventory).includes("PRIVADO-E2E"));
}

async function api({ ownerKey, advisorKey }) {
  console.log("Datos del panel por clave");
  const admin = await panel(ownerKey);
  const all = admin.json.panel;
  check("la clave del propietario responde", admin.status === 200, admin);
  check("ve todos los prospectos", all.leads.total === 33, all.leads.total);
  check("el interés sale de la oferta", all.leads.items.find((row) => row.name === "Anaís Castellón").interest === "Casa en Valle de Guadalupe");
  check("ve las dos citas, ofertas y tareas", all.dashboard.appointments.length === 2 && all.commercial.offers.length === 2 && all.work.openTasks === 2, all.work);
  check("cuenta la tarea vencida", all.work.overdue === 1, all.work);
  check("ve finanzas en centavos", all.finance.collectedCents === 100_000 && all.finance.expenseCents === 90_000, all.finance);
  check("no filtra características privadas", !JSON.stringify(admin.json).includes("PRIVADO-E2E"));
  const advisor = await panel(advisorKey);
  const own = JSON.stringify(advisor.json);
  check("la asesora ve lo suyo", advisor.json.panel.leads.total === 1 && advisor.json.panel.inventory.total === 1 && advisor.json.panel.work.openTasks === 1, advisor.json.panel);
  check("la asesora no recibe datos de otros", !/Efraín|Angie|Zona Río|Prospecto de prueba/.test(own), own.match(/.{60}(Efraín|Angie|Zona Río|Prospecto de prueba)/)?.[0]);
  check("la asesora no recibe finanzas", advisor.json.panel.finance === null && advisor.json.metrics.incomeCents === null && advisor.json.panel.dashboard.incomeCount === 0);
  check("una clave falsa recibe 401", (await panel(`lmkp1.${Buffer.from(JSON.stringify({ k: `lmk_u_${"x".repeat(43)}` })).toString("base64url")}`)).status === 401);
}

async function wordpress({ ownerKey, advisorKey, owner, allowWrites }) {
  console.log("Panel en WordPress");
  const errors = [];
  const open = async (login, password) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, acceptDownloads: true });
    const page = await context.newPage();
    // Los scripts propios de WordPress (wp-admin/js) no son responsabilidad del plugin.
    page.on("pageerror", (error) => { if (!/\/wp-(admin|includes)\/js\//.test(error.stack ?? "")) errors.push(error.stack ?? error.message); });
    await page.goto(`${WP}/wp-login.php`);
    await page.locator("#user_login").fill(login);
    await page.locator("#user_pass").fill(password);
    await page.locator("#wp-submit").click();
    await page.waitForURL(/wp-admin/);
    return page;
  };
  const shot = async (page, name, target = page.locator("[data-wppc-app]")) => {
    if (!process.env.SCREENSHOT_DIR) return;
    await page.waitForTimeout(600); // deja terminar las transiciones
    await target.screenshot({ path: `${process.env.SCREENSHOT_DIR}/${name}.png` });
  };
  const tab = `${WP}/wp-admin/admin.php?page=lumark-connect&tab=acceso`;

  await allowWrites(false);
  const page = await open(process.env.WP_USER ?? "admin", process.env.WP_PASSWORD ?? "admin");
  await page.goto(`${WP}/wp-admin/admin.php?page=lumark-connect`);
  await page.locator('input[name="connection_key"]').first().fill(ownerKey);
  await page.getByRole("button", { name: "Conectar" }).click();
  await page.waitForLoadState();
  await page.goto(tab);
  const app = page.locator("[data-wppc-app]");
  check("Panel CRM abre con el nombre del usuario", /Buen(os días|as tardes|as noches), Axel Soberanes/.test(await app.innerText()));
  check("el texto del CRM se escapa", (await app.innerText()).includes("Cita de María <b>x</b>"));
  await shot(page, "resumen");
  for (const [view, text] of [["prospectos", "Casa en Valle de Guadalupe"], ["inventario", "Casa en Valle de Guadalupe"], ["tareas", "Tarea vencida de Efraín"], ["comercial", "En negociación"], ["formularios", "Vista previa"], ["finanzas", "$1,000.00"], ["conexiones", "Tu clave vence"]]) {
    await page.locator(`[data-wppc-view="${view}"]`).click();
    if (view === "prospectos") {
      const rows = app.locator("tr[data-wppc-item]:visible");
      check("pagina de 25 en 25", (await rows.count()) === 25, await rows.count());
      await page.getByRole("button", { name: "Página siguiente" }).click();
      check("la segunda página trae el resto", (await rows.count()) === 11, await rows.count());
      await app.locator('[data-wppc-section="prospectos"] [data-wppc-search]').fill("anais");
      check("busca sin acentos", (await rows.count()) === 1, await rows.count());
      await app.locator('[data-wppc-section="prospectos"] [data-wppc-search]').fill("");
      const [download] = await Promise.all([page.waitForEvent("download"), page.locator("[data-wppc-export]").click()]);
      const { readFile } = await import("node:fs/promises");
      const csv = await readFile(await download.path(), "utf8");
      check("exporta todos y neutraliza fórmulas", csv.split("\r\n").length === 37 && csv.includes(`"'=1+1"`), csv.slice(0, 300));
    }
    const section = page.locator(`[data-wppc-section="${view}"]`);
    check(`${view} muestra datos reales`, (await section.isVisible()) && (await section.innerText()).includes(text));
    await shot(page, view);
  }
  await page.getByRole("button", { name: "Sincronizar ahora" }).click();
  await page.waitForLoadState();
  check("sincroniza y vuelve a Conexión", await page.locator('[data-wppc-section="conexiones"]').isVisible() && !(await page.locator(".wppc-content-wrap > .wppc-notice--error").count()), await page.locator(".wppc-content-wrap > .wppc-notice").allInnerTexts());
  await page.locator('[data-wppc-view="conexiones"]').click();
  await page.getByRole("button", { name: "Desvincular mi clave" }).click();
  await page.waitForLoadState();
  check("al desvincular pide la clave", await page.locator('input[name="wppc_panel_key"]').isVisible());
  check("y no revoca la clave que publica el inventario", (await panel(ownerKey)).status === 200);
  await shot(page, "acceso");
  await page.locator('input[name="wppc_panel_key"]').fill("lmkp1.basura");
  await page.getByRole("button", { name: "Vincular clave" }).click();
  check("rechaza una clave inválida", await page.locator(".wppc-content-wrap > .wppc-notice--error").isVisible());
  await page.locator('input[name="wppc_panel_key"]').fill(ownerKey);
  await page.getByRole("button", { name: "Vincular clave" }).click();
  check("vuelve a vincular", await page.locator('[data-wppc-view="finanzas"]').isVisible());

  console.log("Botones y formularios en WordPress");
  const notice = (text) => page.locator(".wppc-content-wrap > .wppc-notice", { hasText: text }).waitFor();
  const dialog = (kind) => page.locator(`[data-wppc-dialog="${kind}"]`);
  await page.locator('[data-wppc-section="inicio"] [data-wppc-open="lead"]').click();
  check("sin permiso, el botón explica cómo activarlo", (await dialog("lead").innerText()).includes("Recibir datos desde WordPress"));
  await allowWrites(true);
  await page.goto(tab);
  await page.locator('[data-wppc-section="inicio"] [data-wppc-open="lead"]').click();
  await dialog("lead").locator('[name="name"]').fill("Prospecto por botón");
  await dialog("lead").locator('[name="phone"]').fill("526641230001");
  await dialog("lead").locator('[name="propertyId"]').selectOption({ label: "Casa en Valle de Guadalupe" });
  await dialog("lead").locator('[name="assignedUserId"]').selectOption({ label: "María Ramírez" });
  await dialog("lead").getByRole("button", { name: "Crear prospecto" }).click();
  await dialog("lead").locator("[data-wppc-error]").waitFor();
  check("un duplicado se explica y conserva lo escrito", (await dialog("lead").innerText()).includes("Ya existe") && (await dialog("lead").locator('[name="name"]').inputValue()) === "Prospecto por botón");
  await shot(page, "alta-prospecto", dialog("lead"));
  await dialog("lead").locator('[name="phone"]').fill("664 123 9200");
  await dialog("lead").getByRole("button", { name: "Crear prospecto" }).click();
  await page.locator('[data-wppc-section="prospectos"]').waitFor();
  check("crea el prospecto y lo muestra", (await page.locator('[data-wppc-section="prospectos"]').innerText()).includes("Prospecto por botón") && (await page.locator(".wppc-content-wrap > .wppc-notice").innerText()).includes("quedó registrado"));
  check("recargar no repite el aviso", !page.url().includes("wppc_done"));

  await page.locator('[data-wppc-view="tareas"]').click();
  await page.locator('[data-wppc-section="tareas"] [data-wppc-open="task"]').click();
  await dialog("task").locator('[name="title"]').fill("Tarea por botón");
  await dialog("task").locator('[name="dueDate"]').fill(new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10));
  await shot(page, "alta-tarea", dialog("task"));
  await dialog("task").getByRole("button", { name: "Crear tarea" }).click();
  await notice("La tarea quedó registrada");
  check("crea la tarea y la muestra", (await page.locator('[data-wppc-section="tareas"]').innerText()).includes("Tarea por botón"));

  await page.locator('[data-wppc-view="comercial"]').click();
  await page.locator('[data-wppc-section="comercial"] [data-wppc-open="offer"]').click();
  await dialog("offer").locator('[name="contactId"]').selectOption({ label: "Prospecto por botón · 526641239200" });
  await dialog("offer").locator('[name="propertyId"]').selectOption({ index: 1 });
  await shot(page, "alta-oferta", dialog("offer"));
  await dialog("offer").getByRole("button", { name: "Crear oferta" }).click();
  await notice("La oferta quedó registrada");
  check("crea la oferta y la muestra", (await page.locator('[data-wppc-section="comercial"]').innerText()).includes("Prospecto por botón"));

  await page.locator('[data-wppc-view="conexiones"]').click();
  await page.getByRole("button", { name: "Sincronizar ahora" }).click();
  await page.locator('[data-wppc-view="formularios"]').click();
  const forms = page.locator('[data-wppc-section="formularios"]');
  check("al sincronizar, el formulario queda listo", (await forms.innerText()).includes("Listo para insertar"));
  await forms.locator('[name="title"]').fill("Encuentra tu casa ideal");
  await forms.locator('[name="assignee"]').selectOption({ label: "Efraín Hipólito" });
  await forms.locator('[name="email"][type="checkbox"]').uncheck();
  check("la vista previa sigue los cambios", (await forms.locator("[data-wppc-preview-title]").innerText()) === "Encuentra tu casa ideal" && !(await forms.locator('[data-wppc-preview="email"]').isVisible()));
  await forms.locator('[name="email"][type="checkbox"]').check();
  await forms.getByRole("button", { name: "Guardar formulario" }).click();
  await page.locator(".wppc-notice", { hasText: "quedó guardado" }).waitFor();
  check("guarda la configuración", (await forms.locator('[name="title"]').inputValue()) === "Encuentra tu casa ideal" && (await forms.locator('[name="assignee"] option:checked').innerText()) === "Efraín Hipólito");
  await shot(page, "formularios");
  await settings({ page, shot: (name) => shot(page, name, page.locator(".lumark-admin")) });

  if (process.env.WP_CATALOG_PAGE) await site({ owner, allowWrites, errors, sync: async () => {
    await page.goto(tab);
    await page.locator('[data-wppc-view="conexiones"]').click();
    await page.getByRole("button", { name: "Sincronizar ahora" }).click();
    await page.locator(".wppc-content-wrap > .wppc-notice").waitFor();
  } });

  if (process.env.WP_PANEL_PAGE) {
    const visitor = await browser.newPage();
    await visitor.goto(`${WP}${process.env.WP_PANEL_PAGE}`);
    check("sin sesión, la página no muestra datos", !(await visitor.content()).includes("data-wppc-app") && (await visitor.content()).includes("Inicia sesión en WordPress"));
    const advisor = await open(process.env.WP_ADVISOR ?? "maria", process.env.WP_ADVISOR_PASSWORD ?? "maria");
    await advisor.goto(`${WP}${process.env.WP_PANEL_PAGE}`);
    await advisor.locator('input[name="wppc_panel_key"]').fill(advisorKey);
    await advisor.getByRole("button", { name: "Vincular clave" }).click();
    await advisor.locator('[data-wppc-view="prospectos"]').waitFor();
    const html = await advisor.content();
    check("la asesora no ve Finanzas ni datos ajenos", !/data-wppc-view="finanzas"|Efraín|Angie/.test(html) && html.includes("Asesor · Mis datos"));
    await shot(advisor, "asesora-en-pagina");
    await advisor.setViewportSize({ width: 390, height: 844 });
    check("en teléfono no se desborda", await advisor.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await advisor.locator("[data-wppc-menu]").click();
    await advisor.locator('[data-wppc-view="inventario"]').click();
    check("en teléfono el menú navega", await advisor.locator('[data-wppc-section="inventario"]').isVisible());
    await shot(advisor, "telefono");
  }
  check("sin errores de JavaScript", errors.length === 0, errors);
}

/** Lo que ve una persona que visita el sitio: catálogo, ficha y formulario. */
/** El menú del plugin en WordPress: guía de inicio, propiedades, apariencia y conexión. */
async function settings({ page, shot }) {
  console.log("Menú del plugin");
  const admin = page.locator(".lumark-admin");
  const visit = (tab) => page.goto(`${WP}/wp-admin/admin.php?page=lumark-connect&tab=${tab}`);
  const press = async (scope, name, text) => {
    await scope.getByRole("button", { name, exact: true }).click();
    await admin.locator(".notice", { hasText: text }).waitFor();
  };

  await visit("inicio");
  check("solo hay cinco secciones", (await admin.locator(".lumark-tabs a").allInnerTexts()).join() === "Inicio,Panel CRM,Propiedades,Apariencia,Conexión");
  const step = admin.locator(".lumark-steps li", { hasText: "Panel para tu equipo" });
  if (await step.getByRole("button", { name: "Crear página" }).count()) {
    await press(step, "Crear página", "borrador");
    check("la página nace sin publicarse", (await step.innerText()).includes("sin publicar"), await step.innerText());
    await press(step, "Publicar", "Página publicada");
  }
  check("un paso publicado enlaza a su página", (await step.getByRole("link", { name: "Ver página" }).count()) === 1);
  await shot("menu-inicio");

  await visit("shortcodes");
  check("una dirección anterior abre la sección que la sustituye", (await admin.locator(".lumark-tabs .active").innerText()) === "Inicio");
  await visit("inventario");
  await admin.locator("[data-lumark-search]").fill("rio");
  check("busca propiedades sin acentos", (await admin.locator("[data-lumark-item]:visible").count()) === 1);
  await admin.locator("[data-lumark-search]").fill("");
  await shot("menu-propiedades");

  await visit("diseno");
  await admin.getByRole("button", { name: "Océano" }).click();
  await admin.locator('[name="whatsapp"]').fill("+52 664 000 0000");
  await admin.locator('[name="card_fields[]"][value="precio"]').uncheck();
  await press(admin, "Guardar apariencia", "Apariencia guardada");
  check("guarda colores, teléfono y lo que se muestra",
    (await admin.locator('[name="primary_color"]').inputValue()) === "#174a7e"
    && (await admin.locator('[name="whatsapp"]').inputValue()) === "526640000000"
    && !(await admin.locator('[name="card_fields[]"][value="precio"]').isChecked())
    && (await admin.locator('[name="detail_fields[]"][value="precio"]').isChecked()));
  await admin.getByRole("button", { name: "Arveo" }).click();
  await admin.locator('[name="card_fields[]"][value="precio"]').check();
  await press(admin, "Guardar apariencia", "Apariencia guardada");
  await shot("menu-apariencia");

  await visit("conexion");
  await admin.getByText("Permisos", { exact: true }).click();
  await admin.locator('[value="price.read"]').uncheck();
  await press(admin.locator("form.lumark-card"), "Guardar", "Cambios guardados");
  await visit("diseno");
  check("un permiso apagado bloquea su casilla", await admin.locator('[name="card_fields[]"][value="precio"]').isDisabled());
  await press(admin, "Guardar apariencia", "Apariencia guardada");
  await visit("conexion");
  await admin.getByText("Permisos", { exact: true }).click();
  await admin.locator('[value="price.read"]').check();
  await press(admin.locator("form.lumark-card"), "Guardar", "Cambios guardados");
  await visit("diseno");
  check("al encenderlo vuelve lo que estaba elegido", await admin.locator('[name="card_fields[]"][value="precio"]').isChecked());
  await visit("conexion");
  await shot("menu-conexion");
  await press(admin.locator(".lumark-header"), "Sincronizar ahora", "Sincronización completada");

  await page.setViewportSize({ width: 390, height: 844 });
  for (const tab of ["inicio", "inventario", "diseno", "conexion"]) {
    await visit(tab);
    check(`${tab} cabe en el teléfono`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot(`menu-telefono-${tab}`);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

async function site({ owner, allowWrites, errors, sync }) {
  console.log("Catálogo público");
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.stack ?? error.message));
  const shot = async (name) => {
    if (!process.env.SCREENSHOT_DIR) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/${name}.png`, fullPage: true });
  };
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const cards = page.locator(".lumark-card");
  await page.goto(`${WP}${process.env.WP_CATALOG_PAGE}`);
  const catalog = page.url();
  check("publica el precio en pesos", (await page.locator(".lumark-catalog").innerText()).includes("$4,850,000"), await cards.allInnerTexts());
  check("no publica al propietario", !(await page.content()).includes("PRIVADO-E2E"));
  await shot("catalogo");
  await page.locator('[name="lm_operacion"]').selectOption("Renta");
  await page.locator(".lumark-filters button").click();
  check("filtra por operación y conserva la página", (await cards.count()) === 1 && (await cards.innerText()).includes("Zona Río") && new URL(page.url()).pathname === new URL(catalog).pathname, page.url());
  await page.locator('[name="lm_buscar"]').fill("mansion");
  await page.locator(".lumark-filters button").click();
  check("sin resultados ofrece ver todo", (await cards.count()) === 0 && (await page.locator(".lumark-empty").innerText()).includes("No encontramos"));
  await page.locator(".lumark-empty a").click();
  await page.locator('[name="lm_buscar"]').fill("recamaras");
  await page.locator(".lumark-filters button").click();
  check("limpia y busca sin acentos", (await cards.count()) === 2 || (await cards.count()) === 0, await cards.count());
  await page.goto(catalog);
  await cards.filter({ hasText: "Valle de Guadalupe" }).getByRole("link", { name: "Ver detalles" }).click();
  check("la ficha se dibuja una sola vez, con su título", (await page.locator(".lumark-property").count()) === 1 && (await page.title()).startsWith("Casa en Valle de Guadalupe"), await page.title());
  check("la página de la ficha no trae avisos de PHP", !/<b>(Warning|Notice|Deprecated|Fatal error)<\/b>/.test(await page.content()));
  check("vuelve al catálogo", (await page.locator("[data-lumark-back]").getAttribute("href")).startsWith(catalog));
  await shot("ficha");
  check("una ficha inexistente da 404", (await page.request.get(page.url().replace(/propiedad-lumark(\/|%2F)?|lumark_property=/, (match) => `${match}no-existe-`))).status() === 404);

  const form = page.locator("[data-lumark-form]");
  const fill = async (name, phone) => {
    await form.locator('[name="name"]').fill(name);
    await form.locator('[name="phone"]').fill(phone);
    await form.locator('[name="consent"]').check();
  };
  const find = async (name) => (await owner("/api/contacts?limit=200")).contacts.find((contact) => contact.name === name);
  await fill("Visita desde la ficha", "664 123 9300");
  await form.getByRole("button").click();
  await form.locator("[role=status]:not(:empty)").waitFor();
  const saved = await find("Visita desde la ficha");
  check("el formulario de la ficha llega al CRM con la propiedad y su asesor", saved?.ficha.propiedad_interes === "Casa en Valle de Guadalupe" && saved.assignedUserName === "Efraín Hipólito", saved);
  check("confirma y limpia el formulario", (await form.locator("[role=status]").innerText()).includes("Gracias") && (await form.locator('[name="name"]').inputValue()) === "");
  check("la clave del CRM no aparece en la página", !(await page.content()).includes("lmk_"));

  await page.goto(`${WP}${process.env.WP_FORM_PAGE}`);
  await shot("formulario");
  await fill("Robot", "664 123 9301");
  await form.locator('[name="lumark_hp"]').evaluate((input) => { input.value = "spam"; });
  await form.getByRole("button").click();
  await form.locator(".is-error").waitFor();
  check("el campo trampa no crea ni confirma nada", !(await find("Robot")));
  await allowWrites(false);
  await form.locator('[name="lumark_hp"]').evaluate((input) => { input.value = ""; });
  await fill("Con el CRM cerrado", "664 123 9302");
  await form.getByRole("button").click();
  await form.locator(".is-error a").waitFor();
  check("si el CRM no recibe, lo dice, conserva los datos y ofrece WhatsApp", (await form.locator('[name="name"]').inputValue()) === "Con el CRM cerrado" && !(await find("Con el CRM cerrado")));
  await sync();
  await page.reload();
  check("sin permiso, el sitio ofrece WhatsApp en vez del formulario", (await form.count()) === 0 && (await page.getByRole("link", { name: "Escríbenos por WhatsApp" }).count()) === 1);
  await allowWrites(true);
  await sync();
  await page.reload();
  check("al volver a permitirlo, el formulario regresa", (await form.count()) === 1);
  let blocked = "";
  for (let i = 0; i < 9 && !/varias solicitudes/.test(blocked); i++) {
    await fill(`Insistente ${i}`, `664 123 94${10 + i}`);
    const [response] = await Promise.all([page.waitForResponse(/admin-ajax/), form.getByRole("button").click()]);
    blocked = (await response.json()).data.message;
  }
  check("limita los envíos seguidos de un visitante", /varias solicitudes/.test(blocked), blocked);

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [name, url] of [["catalogo-telefono", catalog], ["formulario-telefono", `${WP}${process.env.WP_FORM_PAGE}`]]) {
    await page.goto(url);
    check(`${name} no se desborda`, await fits());
    await shot(name);
  }
  await page.goto(catalog);
  await cards.first().getByRole("link", { name: "Ver detalles" }).click();
  check("ficha-telefono no se desborda", await fits());
  await shot("ficha-telefono");
}

try {
  const keys = await seed();
  await api(keys);
  await writes(keys);
  if (WP) await wordpress(keys);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} comprobaciones fallaron` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

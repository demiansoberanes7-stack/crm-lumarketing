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
  const token = JSON.parse(Buffer.from(key.slice(6), "base64url").toString()).k;
  const response = await fetch(`${BASE}/api/connect/v1/panel`, { headers: { "X-Lumark-User-Token": token } });
  return { status: response.status, json: await response.json() };
};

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
  for (const [title, contactId, assignedUserId, offset] of [["Cita de María <b>x</b>", anais, team.maria, 2], ["Cita de Efraín", angie, team.efrain, 3]]) {
    await owner("/api/bookings", "POST", { kind: "session", activityType: "cita", contactId, title, startUtc: day(offset), location: "Presencial", notes: "Seguimiento por WhatsApp", assignedUserId, durationMinutes: 60 });
  }
  await owner("/api/charges", "POST", { monto: 100_000, metodo: "efectivo" });
  await owner("/api/expenses", "POST", { descripcion: "Publicidad", categoria: "marketing", monto: 90_000, metodo: "efectivo" });

  const integration = await owner("/api/settings/integrations", "POST", { siteUrl: WP ?? "http://localhost:8099", environment: "local" });
  const integrationId = integration.integration.id;
  // El propietario habilita el módulo para que la asesora pueda generar su clave.
  await owner("/api/settings/modules", "PATCH", { hidden: [], labels: {}, hideSectionLabels: false, roleVisibility: { "/settings/integrations": "member" } });
  const maria = await user("maria@e2e.test", "María Ramírez");
  const issued = await maria("/api/settings/wordpress-panel-crm", "POST", { integrationId });
  return { ownerKey: integration.credentials.connectionKey, advisorKey: issued.key };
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

async function wordpress({ ownerKey, advisorKey }) {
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
  const shot = async (page, name) => {
    if (!process.env.SCREENSHOT_DIR) return;
    await page.waitForTimeout(600); // deja terminar las transiciones
    await page.locator("[data-wppc-app]").screenshot({ path: `${process.env.SCREENSHOT_DIR}/${name}.png` });
  };
  const tab = `${WP}/wp-admin/admin.php?page=lumark-connect&tab=acceso`;

  const page = await open(process.env.WP_USER ?? "admin", process.env.WP_PASSWORD ?? "admin");
  await page.goto(`${WP}/wp-admin/admin.php?page=lumark-connect`);
  await page.locator('input[name="connection_key"]').first().fill(ownerKey);
  await page.getByRole("button", { name: "Conectar WordPress Panel CRM" }).click();
  await page.waitForLoadState();
  await page.goto(tab);
  const app = page.locator("[data-wppc-app]");
  check("Panel CRM abre con el nombre del usuario", /Buen(os días|as tardes|as noches), Axel Soberanes/.test(await app.innerText()));
  check("el texto del CRM se escapa", (await app.innerText()).includes("Cita de María <b>x</b>"));
  await shot(page, "resumen");
  for (const [view, text] of [["prospectos", "Prospecto de prueba 39"], ["inventario", "Casa en Valle de Guadalupe"], ["tareas", "Tarea vencida de Efraín"], ["comercial", "En negociación"], ["finanzas", "$1,000.00"], ["conexiones", "Tu clave vence"]]) {
    await page.locator(`[data-wppc-view="${view}"]`).click();
    if (view === "prospectos") {
      const rows = app.locator("tr[data-wppc-item]:visible");
      check("pagina de 25 en 25", (await rows.count()) === 25, await rows.count());
      await page.getByRole("button", { name: "Página siguiente" }).click();
      check("la segunda página trae el resto", (await rows.count()) === 8, await rows.count());
      await app.locator('[data-wppc-section="prospectos"] [data-wppc-search]').fill("anais");
      check("busca sin acentos", (await rows.count()) === 1, await rows.count());
      await app.locator('[data-wppc-section="prospectos"] [data-wppc-search]').fill("");
      const [download] = await Promise.all([page.waitForEvent("download"), page.locator("[data-wppc-export]").click()]);
      const { readFile } = await import("node:fs/promises");
      const csv = await readFile(await download.path(), "utf8");
      check("exporta todos y neutraliza fórmulas", csv.split("\r\n").length === 34 && csv.includes(`"'=1+1"`), csv.slice(0, 300));
    }
    const section = page.locator(`[data-wppc-section="${view}"]`);
    check(`${view} muestra datos reales`, (await section.isVisible()) && (await section.innerText()).includes(text));
    await shot(page, view);
  }
  await page.getByRole("button", { name: "Sincronizar ahora" }).click();
  await page.waitForLoadState();
  check("sincroniza y vuelve a Conexión", await page.locator('[data-wppc-section="conexiones"]').isVisible() && !(await page.locator(".wppc-notice--error").count()), await page.locator(".wppc-notice").allInnerTexts());
  await page.locator('[data-wppc-view="conexiones"]').click();
  await page.getByRole("button", { name: "Desvincular mi clave" }).click();
  await page.waitForLoadState();
  check("al desvincular pide la clave", await page.locator('input[name="wppc_panel_key"]').isVisible());
  check("y no revoca la clave que publica el inventario", (await panel(ownerKey)).status === 200);
  await shot(page, "acceso");
  await page.locator('input[name="wppc_panel_key"]').fill("lmkp1.basura");
  await page.getByRole("button", { name: "Vincular clave" }).click();
  check("rechaza una clave inválida", await page.locator(".wppc-notice--error").isVisible());
  await page.locator('input[name="wppc_panel_key"]').fill(ownerKey);
  await page.getByRole("button", { name: "Vincular clave" }).click();
  check("vuelve a vincular", await page.locator('[data-wppc-view="finanzas"]').isVisible());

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

try {
  const keys = await seed();
  await api(keys);
  if (WP) await wordpress(keys);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} comprobaciones fallaron` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

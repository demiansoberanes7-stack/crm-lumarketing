/**
 * E2E de la lista desplegable del CRM, las notas en la lista del día y las
 * fichas en bloques. Guion: tests/e2e/us-desplegables-fichas.md
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true y AGENDA=on.
 * SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-desplegables-fichas solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const scale = SHOTS ? 2 : 1;
const desk = await browser.newContext({ baseURL: BASE, serviceWorkers: "block", viewport: { width: 1440, height: 1000 }, deviceScaleFactor: scale });
desk.setDefaultTimeout(15_000);
const api = async (path, method = "GET", data) => {
  const res = await desk.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
  return res.json();
};
await api("/api/auth/sign-up/email", "POST", { email: `lista-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña Prueba" });
await api("/api/auth/organization", "POST", { name: `ARVEO ${run}` });
const { contact } = await api("/api/contacts", "POST", { name: "Ana Prueba", phone: "6641230001" });
await api(`/api/contacts/${contact.id}`, "PATCH", { priority: "alta", amountCents: 120_000_000 });
const { supplier } = await api("/api/suppliers", "POST", { name: "Luis Proveedor" });
await api(`/api/suppliers/${supplier.id}`, "PATCH", { tradeName: "Luis Creativo", phone: "6641230002", rating: 5, category: "servicios" });
const { projectId } = await api("/api/projects", "POST", { name: "Alianza de prueba" });
const { today } = await api("/api/bookings");
const until = new Date(Date.parse(today) + 14 * 86_400_000).toISOString().slice(0, 10);
const { slots } = await api(`/api/calendar/availability?from=${today}&to=${until}`);
const byDay = Map.groupBy(slots.filter((slot) => slot.dayIso > today), (slot) => slot.dayIso);
const [day, free] = [...byDay].find(([, list]) => list.length >= 6) ?? [];
if (!day) throw new Error("Sin un día con huecos para la prueba");
const NOTES = "Llevar la carpeta azul y confirmar el estacionamiento";
await api("/api/bookings", "POST", { kind: "session", startUtc: free[0].startUtc, title: "Con notas", durationMinutes: 30, notes: NOTES, contactId: contact.id });
await api("/api/bookings", "POST", { kind: "session", startUtc: free[4].startUtc, title: "Sin apuntes", durationMinutes: 30 });
await api(`/api/projects/${projectId}/tasks`, "POST", { title: "Confirmar horarios", description: "Coordinar la primera reunión.", prioridad: "alta", dueDate: `${day}T12:00:00.000Z` });

const errors = [];
const phone = await browser.newContext({ baseURL: BASE, serviceWorkers: "block", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: scale, storageState: await desk.storageState() });
phone.setDefaultTimeout(15_000);
const page = await phone.newPage();
const mouse = await desk.newPage();
for (const target of [page, mouse]) target.on("pageerror", (error) => errors.push(error.message));
const shot = async (target, name) => { if (SHOTS) { await target.waitForTimeout(500); await target.screenshot({ path: `${SHOTS}/${name}.png`, style: "nextjs-portal{display:none}" }); } };
const menuOf = (target) => target.locator("[data-select-menu]");
const gone = (target) => menuOf(target).waitFor({ state: "detached" }).then(() => true, () => false);
const fits = (target) => target.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

console.log("== Celular: ficha de prospecto y lista ==");
await page.goto("/prospectos");
await page.getByText("Ana Prueba").first().tap();
await page.locator("[data-contact-record]").waitFor();
check("arriba se ve la etapa y el monto", /etapa/i.test(await page.locator("[data-contact-summary]").innerText()) && (await page.locator("[data-contact-summary]").innerText()).includes("1,200,000.00"));
await shot(page, "ficha-prospecto");
const priority = page.locator('[data-inline-field="Prioridad"] select');
await priority.scrollIntoViewIfNeeded();
await priority.tap();
await menuOf(page).waitFor();
check("tocar abre la lista del CRM con las cuatro opciones", (await menuOf(page).getByRole("option").count()) === 4);
check("la elegida va marcada", (await menuOf(page).getByRole("option", { selected: true }).innerText()).trim() === "Alta");
const box = await menuOf(page).boundingBox();
check("cabe en la pantalla", box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, box);
check("cada opción se toca cómoda", (await menuOf(page).getByRole("option").first().boundingBox()).height >= 44);
await shot(page, "lista-celular");
const saved = page.waitForResponse((res) => res.url().includes("/api/contacts/") && res.request().method() === "PATCH");
await menuOf(page).getByRole("option", { name: "Media" }).tap();
check("elegir guarda el dato", (await saved).ok() && (await api(`/api/contacts/${contact.id}`)).contact.priority === "media");
check("y cierra la lista", await gone(page));
const dialog = page.getByRole("dialog", { name: /Ana Prueba/ }).first();
await priority.tap();
await menuOf(page).waitFor();
await page.touchscreen.tap(40, 30);
check("tocar fuera cierra la lista y no la ficha", await gone(page) && await dialog.isVisible());
check("sin desborde en la ficha", await fits(page));

console.log("== Celular: calendario ==");
await page.goto("/bookings");
if (day.slice(0, 7) !== today.slice(0, 7)) await page.getByRole("button", { name: /siguiente/i }).first().tap();
const cell = page.getByRole("button", { name: new RegExp(`\\b${Number(day.slice(8))} de `) }).first();
if (await cell.count()) await cell.tap();
const agenda = page.locator("[data-agenda-list]");
await agenda.getByText("Con notas").waitFor();
const row = (title) => agenda.getByRole("listitem").filter({ hasText: title });
check("la lista del día muestra las notas", (await row("Con notas").innerText()).includes(NOTES));
check("ya no muestra al responsable", !(await agenda.innerText()).includes("Dueña Prueba"));
check("sin notas lo dice", (await row("Sin apuntes").innerText()).includes("Sin notas"));
await shot(page, "calendario-notas");
await row("Con notas").getByRole("button").tap();
const cita = page.getByRole("dialog", { name: "Detalle de Con notas" });
await cita.locator("[data-booking-when]").waitFor();
await shot(page, "ficha-cita");
check("la cita ya no ofrece cancelar", (await cita.getByRole("button", { name: "Cancelar cita" }).count()) === 0);
await cita.getByRole("button", { name: "Reagendar cita" }).tap();
const move = cita.getByRole("form", { name: "Reagendar" });
await move.waitFor();
await shot(page, "reagendar");
const bookings = async () => (await api(`/api/bookings?from=${day}&to=${until}`)).bookings;
const before = (await bookings()).find((item) => item.title === "Con notas");
const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
// Encima de la otra cita: el servidor lo rechaza y todo queda como estaba.
await move.getByLabel("Hora").fill(clock(free[4].startMinutes));
await move.getByRole("button", { name: "Guardar horario" }).tap();
await cita.getByRole("alert").first().waitFor();
check("no deja encimar dos citas", (await bookings()).find((item) => item.id === before.id).scheduledAtUtc === before.scheduledAtUtc);
await move.getByLabel("Hora").fill(clock(free[1].startMinutes));
await move.getByLabel("Duración").tap();
await menuOf(page).getByRole("option", { name: "45 min" }).tap();
await move.getByRole("button", { name: "Guardar horario" }).tap();
await move.waitFor({ state: "detached" });
const after = (await bookings()).filter((item) => item.title === "Con notas");
check("mueve la misma cita, con su nueva duración y sin crear otra", after.length === 1 && after[0].id === before.id && after[0].scheduledAtUtc === free[1].startUtc && after[0].durationMinutes === 45 && after[0].status === "agendada", after);
await cita.getByRole("button", { name: "Editar notas" }).tap();
await cita.getByRole("textbox", { name: "Notas" }).fill("Nota corregida");
await cita.getByRole("button", { name: "Guardar", exact: true }).tap();
check("las notas se corrigen al tocarlas", await cita.getByText("Nota corregida").waitFor().then(() => true, () => false));

console.log("== Celular: tarea, proyecto y proveedor ==");
await page.goto("/tareas");
const task = page.getByRole("listitem", { name: "Tarea: Confirmar horarios" });
await task.getByRole("button", { expanded: false }).first().tap();
await task.locator("[data-task-record]").waitFor();
for (const label of ["título", "descripción", "estado", "responsable", "contacto", "prioridad", "fecha límite", "horario"]) {
  check(`tarea: «${label}» se sigue editando`, (await task.getByRole("button", { name: `Editar ${label}`, exact: true }).count()) === 1);
}
await shot(page, "ficha-tarea");
check("tarea: sin desborde", await fits(page));
await page.goto(`/projects?projectId=${projectId}`);
await page.locator("[data-project-record]").waitFor();
await shot(page, "ficha-proyecto-arriba");
await page.locator("[data-project-record]").scrollIntoViewIfNeeded();
await shot(page, "ficha-proyecto");
check("proyecto: sin desborde", await fits(page));
await page.goto("/suppliers");
await page.getByText("Luis Proveedor").first().tap();
await page.locator("[data-supplier-record]").waitFor();
await page.locator('[data-inline-field="Categoría"]').scrollIntoViewIfNeeded();
await shot(page, "ficha-proveedor");
check("proveedor: sin desborde", await fits(page));
const supplierCard = page.getByRole("dialog", { name: "Ficha de proveedor Luis Proveedor" });
check("proveedor: mismas secciones que la ficha del prospecto y botones abajo", (await supplierCard.locator(".record-section").count()) === 3 && await supplierCard.locator("[data-supplier-summary]").count() === 1 && await supplierCard.locator(".panel-actions").getByRole("button", { name: "Archivar" }).isVisible());
await supplierCard.locator("[data-supplier-summary]").scrollIntoViewIfNeeded();
await shot(page, "ficha-proveedor-arriba");
await page.setViewportSize({ width: 1280, height: 850 });
await page.waitForTimeout(300);
const wideCard = await supplierCard.boundingBox();
check("proveedor en escritorio: panel a la derecha, de alto completo", wideCard.x + wideCard.width >= 1279 && wideCard.height >= 849 && wideCard.width <= 480, wideCard);
await shot(page, "ficha-proveedor-escritorio");

console.log("== Computadora: ratón y teclado ==");
await mouse.goto("/prospectos");
await mouse.getByText("Ana Prueba").first().click();
await mouse.locator("[data-contact-record]").waitFor();
await shot(mouse, "escritorio-prospecto");
const field = mouse.locator('[data-inline-field="Prioridad"] select');
await field.click();
await menuOf(mouse).waitFor();
check("un clic abre la lista y el foco sigue en el campo", await field.evaluate((el) => el === document.activeElement && el.getAttribute("aria-expanded") === "true"));
await shot(mouse, "escritorio-lista");
await mouse.keyboard.press("Escape");
check("Escape cierra la lista y no la ficha", await gone(mouse) && await mouse.locator("[data-contact-record]").isVisible());
await mouse.keyboard.press("ArrowDown");
await menuOf(mouse).waitFor();
await mouse.keyboard.press("ArrowDown");
const announced = await field.evaluate((el) => document.getElementById(el.getAttribute("aria-activedescendant"))?.textContent);
check("la flecha avanza y el lector sabe en cuál va", announced === "Baja", announced);
await mouse.keyboard.press("a");
const byKey = mouse.waitForResponse((res) => res.url().includes("/api/contacts/") && res.request().method() === "PATCH");
await mouse.keyboard.press("Enter");
check("teclear la inicial y Enter elige", (await byKey).ok() && (await api(`/api/contacts/${contact.id}`)).contact.priority === "alta");
const long = mouse.locator('[data-inline-field="Medio de contacto"] select');
await long.click();
await menuOf(mouse).waitFor();
await mouse.keyboard.press("End");
const seen = await menuOf(mouse).evaluate((menu) => {
  const last = [...menu.querySelectorAll('[role="option"]')].at(-1).getBoundingClientRect();
  const frame = menu.getBoundingClientRect();
  return last.bottom <= frame.bottom + 1 && last.top >= frame.top;
});
check("en una lista larga, Fin lleva a la última a la vista", seen);
await mouse.mouse.click(20, 500);
check("clic fuera solo cierra la lista", await gone(mouse) && await mouse.locator("[data-contact-record]").isVisible());

await mouse.goto(`/projects?projectId=${projectId}`);
const card = mouse.getByRole("listitem", { name: "Tarea: Confirmar horarios" });
await card.getByRole("button", { expanded: false }).first().click();
const cut = await card.locator("[data-task-record]").evaluate((el) => [...el.querySelectorAll("*")].some((child) => child.getClientRects().length > 0 && !child.classList.contains("sr-only") && child.getBoundingClientRect().right > el.getBoundingClientRect().right + 2));
check("en el tablero, la ficha de la tarea cabe en su columna", !cut);
await card.scrollIntoViewIfNeeded();
await shot(mouse, "escritorio-tablero");
await phone.addCookies([{ name: "zorro-theme", value: "dark", url: BASE }]);
await page.goto("/prospectos");
await page.getByText("Ana Prueba").first().tap();
await priority.tap();
await menuOf(page).waitFor();
await shot(page, "oscuro-prospecto");

check("sin errores de JavaScript", errors.length === 0, errors);
await browser.close();
console.log(failures ? `\n${failures} fallo(s)` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

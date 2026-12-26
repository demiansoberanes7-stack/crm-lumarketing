/**
 * E2E de la lista del día en el calendario: tocar la casilla muestra todas las
 * citas (también las que no caben), y cada una se elimina desde ahí.
 * Guion: tests/e2e/us-calendario-dia.md
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true y AGENDA=on.
 * SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-calendario-dia solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 1100 }, deviceScaleFactor: SHOTS ? 2 : 1 });
context.setDefaultTimeout(15_000);
const api = async (path, method = "GET", data) => {
  const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
  return res.json();
};
await api("/api/auth/sign-up/email", "POST", { email: `dia-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" });
await api("/api/auth/organization", "POST", { name: `ARVEO ${run}` });

const { today } = await api("/api/bookings");
const until = new Date(Date.parse(today) + 7 * 86_400_000).toISOString().slice(0, 10);
const { slots } = await api(`/api/calendar/availability?from=${today}&to=${until}`);
// Un día del mes que se abre por defecto, con huecos de sobra y separados.
const byDay = Map.groupBy(slots.filter((slot) => slot.dayIso > today), (slot) => slot.dayIso);
const [day, daySlots] = [...byDay].map(([key, list]) => {
  let end = 0;
  return [key, list.filter((slot) => slot.startMinutes >= end && (end = slot.startMinutes + 60))];
}).find(([, list]) => list.length >= 5) ?? [];
if (!day) throw new Error("Sin un día con cinco huecos para la prueba");
const titles = ["Quinta", "Cuarta", "Tercera", "Segunda", "Primera"].map((name) => `${name} cita ${run}`);
// Se crean de la más tarde a la más temprana: la pantalla debe reordenarlas.
for (const [index, title] of titles.entries()) {
  await api("/api/bookings", "POST", { kind: "session", startUtc: daySlots[4 - index].startUtc, title, durationMinutes: 30 });
}
const ordered = titles.toReversed();
const { projectId } = await api("/api/projects", "POST", { name: `Proyecto ${run}` });
await api(`/api/projects/${projectId}/tasks`, "POST", { title: `Tarea ${run}`, dueDate: `${day}T12:00:00.000Z` });

const errors = [];
const open = async (target) => {
  target.on("pageerror", (error) => errors.push(error.message));
  await target.goto(`${BASE}/bookings`, { waitUntil: "domcontentloaded" });
  if (day.slice(0, 7) !== today.slice(0, 7)) await target.getByRole("button", { name: "Periodo siguiente" }).click();
};
const page = await context.newPage();
await open(page);
const label = new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(day));
const cellOf = (target) => target.getByRole("button", { name: new RegExp(`^Ver el ${label}`) });
const list = page.getByRole("dialog", { name: new RegExp(label, "i") });
const rowsOf = (dialog) => dialog.getByRole("listitem");

await page.getByText("+3 más").waitFor();
if (SHOTS) await page.screenshot({ path: `${SHOTS}/calendario-mes.png` });
// Clic en el espacio vacío de abajo de la casilla, no en el número.
const bottom = await cellOf(page).evaluate((el) => {
  const cell = el.closest(".relative");
  cell.scrollIntoView({ block: "center" });
  const box = cell.getBoundingClientRect();
  return { x: box.right - 8, y: box.bottom - 4 };
});
await page.mouse.click(bottom.x, bottom.y);
await list.waitFor();
const texts = await rowsOf(list).allTextContents();
check("la lista trae las 5 citas y la tarea", texts.length === 6, texts);
const shown = texts.map((text) => ordered.findIndex((title) => text.includes(title))).filter((index) => index >= 0);
check("en orden de hora", shown.join() === "0,1,2,3,4", texts);
check("la tarea se ve pero no se borra desde aquí", (await rowsOf(list).filter({ hasText: `Tarea ${run}` }).getByRole("button", { name: /^Eliminar/ }).count()) === 0);
if (SHOTS) await page.screenshot({ path: `${SHOTS}/lista-del-dia.png` });

await list.getByText(ordered[4]).click();
const detail = page.getByRole("dialog", { name: `Detalle de ${ordered[4]}` });
await detail.waitFor();
await detail.getByRole("button", { name: "Cerrar" }).click();
await list.waitFor();
check("al cerrar una cita se vuelve a la lista del día", await list.isVisible());

const stored = async () => (await api(`/api/bookings?from=${day}&to=${day}`)).bookings.map((item) => item.title);
const trash = (dialog, title) => dialog.getByRole("button", { name: `Eliminar ${title}`, exact: true });
await trash(list, ordered[3]).click();
if (SHOTS) await page.screenshot({ path: `${SHOTS}/confirmar-borrado.png` });
await list.getByRole("button", { name: "No", exact: true }).click();
check("«No» conserva la cita", (await stored()).includes(ordered[3]));

await context.route("**/api/bookings/*", (route) => route.request().method() === "DELETE" ? route.abort() : route.continue());
await trash(list, ordered[3]).click();
await list.getByRole("button", { name: "Sí, eliminar" }).click();
await list.getByRole("alert").waitFor();
check("si falla la red lo dice y conserva la cita", (await rowsOf(list).count()) === 6);
await context.unroute("**/api/bookings/*");
await list.getByRole("button", { name: "Sí, eliminar" }).click();
await rowsOf(list).filter({ hasText: ordered[3] }).waitFor({ state: "detached" });
const left = await stored();
check("elimina solo la cita elegida", left.length === 4 && !left.includes(ordered[3]), left);

await page.keyboard.press("Escape");
await list.waitFor({ state: "detached" });
await cellOf(page).focus();
await page.keyboard.press("Enter");
await list.waitFor();
await list.getByRole("button", { name: "Agregar actividad este día" }).click();
await page.getByRole("heading", { name: "Nueva actividad" }).waitFor();
check("agregar abre el alta con ese día", (await page.locator('input[type="date"]').first().inputValue()) === day);

await page.getByRole("button", { name: "Semana", exact: true }).click();
if ((await cellOf(page).count()) === 0) await page.getByRole("button", { name: "Periodo siguiente" }).click();
await cellOf(page).click();
await list.waitFor();
await rowsOf(list).nth(4).waitFor();
check("en Semana, el encabezado del día abre la misma lista", (await rowsOf(list).count()) === 5);

const phone = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: SHOTS ? 2 : 1, storageState: await context.storageState() });
phone.setDefaultTimeout(15_000);
const mobile = await phone.newPage();
await open(mobile);
await mobile.getByText("+2 más").waitFor();
await mobile.getByText("+2 más").tap({ force: true });
const mobileList = mobile.getByRole("dialog", { name: new RegExp(label, "i") });
await mobileList.waitFor();
check("celular: tocar la casilla abre la lista completa", (await rowsOf(mobileList).count()) === 5);
check("celular: sin desborde horizontal", await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
if (SHOTS) { await mobile.waitForTimeout(400); await mobile.screenshot({ path: `${SHOTS}/lista-del-dia-celular.png` }); }
await trash(mobileList, ordered[0]).tap();
await mobileList.getByRole("button", { name: "Sí, eliminar" }).tap();
await rowsOf(mobileList).filter({ hasText: ordered[0] }).waitFor({ state: "detached" });
check("celular: también elimina", (await stored()).length === 3);
await mobileList.getByRole("button", { name: "Agregar actividad este día" }).tap();
await mobile.getByRole("heading", { name: "Nueva actividad" }).waitFor();
await mobile.waitForTimeout(600);
check("celular: el alta queda a la vista", await mobile.getByRole("heading", { name: "Nueva actividad" }).evaluate((el) => { const box = el.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; }));

check("sin errores de JavaScript", errors.length === 0, errors);
await browser.close();
console.log(failures ? `\n${failures} fallo(s)` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

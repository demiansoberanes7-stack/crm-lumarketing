/**
 * E2E de roles y bajas del equipo, y del teléfono en el detalle de una cita.
 * Guion: tests/e2e/us-roles-equipo.md
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true y AGENDA=on.
 * SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { aceptarConfirmaciones } from "./lib/confirmaciones.mjs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-roles-equipo solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const PASSWORD = "password-e2e-123";
const run = Date.now().toString(36);

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
};
const appears = (locator, timeout = 20_000) => locator.waitFor({ timeout }).then(() => true, () => false);
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});

async function person(path, data) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 1100 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  context.setDefaultTimeout(30_000);
  const call = async (url, method = "GET", body) => {
    const res = await context.request.fetch(BASE + url, { method, headers: { origin: BASE }, ...(body ? { data: body } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const res = await call(path, "POST", data);
  if (res.status !== 200) throw new Error(`${path}: ${res.status} ${JSON.stringify(res.json)}`);
  return { context, call };
}
const signIn = (email) => person("/api/auth/sign-in/email", { email, password: PASSWORD });

try {
  const owner = await person("/api/auth/sign-up/email", { email: `duena-${run}@e2e.test`, password: PASSWORD, name: "Dueña" });
  await owner.call("/api/auth/organization", "POST", { name: `Roles ${run}` });
  for (const name of ["ana", "beto", "caro"]) {
    const res = await owner.call("/api/settings/team", "POST", { name: `${name} ${run}`, email: `${name}-${run}@e2e.test`, password: PASSWORD });
    if (res.status !== 201) throw new Error(`alta ${name}: ${res.status}`);
  }
  const members = async () => (await owner.call("/api/settings/team")).json.members;
  const idOf = async (name) => (await members()).find((m) => m.name === `${name} ${run}`)?.id;
  const roleOf = async (name) => (await members()).find((m) => m.name === `${name} ${run}`)?.role;
  const [ana, beto] = [await signIn(`ana-${run}@e2e.test`), await signIn(`beto-${run}@e2e.test`)];

  // Ana tiene la app abierta mientras le cambian el rol. No vuelve a tocarla.
  const anaPage = await ana.context.newPage();
  await anaPage.goto(`${BASE}/bookings`, { waitUntil: "domcontentloaded" });
  const adminLink = anaPage.locator('nav a[href="/lab"], aside a[href="/lab"]').first();
  await anaPage.locator('a[href="/contacts"], a[href="/tasks"]').first().waitFor();
  await anaPage.waitForTimeout(1500);
  check("de miembro, Ana no ve el Laboratorio", (await adminLink.count()) === 0);
  let res = await ana.call("/api/settings/team", "PATCH", { memberId: await idOf("beto"), role: "admin" });
  check("un miembro no puede nombrar administradores", res.status === 403, res);

  const page = await owner.context.newPage();
  await aceptarConfirmaciones(page);
  await page.goto(`${BASE}/settings/roles`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: `Hacer administrador a ana ${run}` }).click();
  check("el propietario nombra administradora a Ana", await appears(page.getByRole("button", { name: `Quitar administrador a ana ${run}` })));
  const questions = await page.evaluate(() => window.__confirmaciones);
  check("antes pregunta y explica qué cambia", /administrador a ana/.test(questions[0] ?? ""), questions);
  check("el menú de Ana se actualiza solo", await adminLink.waitFor({ state: "attached", timeout: 20_000 }).then(() => true, () => false));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/roles.png`, fullPage: true });

  // Ana, ya administradora.
  res = await ana.call("/api/settings/team", "PATCH", { memberId: await idOf("beto"), role: "admin" });
  check("un administrador nombra a otro", res.status === 200 && (await roleOf("beto")) === "admin", res);
  res = await ana.call("/api/settings/team", "PATCH", { memberId: await idOf("beto"), role: "member" });
  check("pero no puede quitarle el cargo", res.status === 403 && (await roleOf("beto")) === "admin", res);
  const ownerId = (await members()).find((m) => m.role === "owner").id;
  res = await ana.call("/api/settings/team", "PATCH", { memberId: ownerId, role: "member" });
  check("ni tocar al propietario", res.status === 403, res);
  res = await ana.call("/api/settings/team", "PATCH", { memberId: await idOf("ana"), role: "member" });
  check("ni cambiar su propio rol", res.status === 403, res);
  res = await owner.call("/api/settings/team", "PATCH", { memberId: await idOf("caro"), role: "owner" });
  check("nadie se vuelve propietario por esta vía", res.status === 422 || res.status === 400, res);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: `Quitar administrador a ana ${run}` }).click();
  check("el propietario le quita el cargo a Ana", await appears(page.getByRole("button", { name: `Hacer administrador a ana ${run}` })));
  check("Ana pierde el menú de administración sin recargar", await adminLink.waitFor({ state: "detached", timeout: 20_000 }).then(() => true, () => false));

  // Dos cambios seguidos: el segundo cae mientras la app de Ana se reconecta.
  // Espera a que la conexión en vivo haya vuelto tras el cambio anterior.
  await anaPage.waitForTimeout(6_000);
  const anaId = await idOf("ana");
  await owner.call("/api/settings/team", "PATCH", { memberId: anaId, role: "admin" });
  const promoted = await adminLink.waitFor({ state: "attached", timeout: 10_000 }).then(() => true, () => false);
  await owner.call("/api/settings/team", "PATCH", { memberId: anaId, role: "member" });
  check("con dos cambios seguidos, el menú de Ana queda con el último rol", promoted && (await adminLink.waitFor({ state: "detached", timeout: 20_000 }).then(() => true, () => false)), { promoted });

  // Baja: Ana sigue con la pantalla abierta y no hace nada.
  const card = page.locator("div").filter({ has: page.getByRole("button", { name: `Eliminar a ana ${run}` }) }).last();
  await page.getByRole("button", { name: `Eliminar a ana ${run}` }).click();
  await card.or(page.locator("body")).getByRole("button", { name: "Confirmar baja" }).first().click();
  const startedAt = Date.now();
  const out = await anaPage.waitForURL(/\/login/, { timeout: 20_000, waitUntil: "commit" }).then(() => true, () => false);
  check("al eliminarla, Ana sale a la pantalla de entrada sin tocar nada", out, anaPage.url());
  if (out) console.log(`     tardó ${((Date.now() - startedAt) / 1000).toFixed(1)} s`);
  check("su sesión ya no sirve", (await ana.call("/api/bookings")).status === 401);
  check("ni puede volver a entrar", await signIn(`ana-${run}@e2e.test`).then(() => false, () => true));

  // Sin aviso en vivo (equipo dormido o sin red): la siguiente lectura la saca.
  const betoPage = await beto.context.newPage();
  await betoPage.route("**/api/events", (route) => route.abort());
  await betoPage.goto(`${BASE}/bookings`, { waitUntil: "domcontentloaded" });
  await betoPage.locator('a[href="/contacts"], a[href="/tasks"]').first().waitFor();
  await betoPage.waitForTimeout(1500);
  await owner.call("/api/settings/team", "DELETE", { memberId: await idOf("beto") });
  await betoPage.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  check("si el aviso no llega, sale al volver a la pestaña", await betoPage.waitForURL(/\/login/, { timeout: 20_000, waitUntil: "commit" }).then(() => true, () => false), betoPage.url());

  // Calendario: el teléfono del cliente abre su chat de WhatsApp.
  const contact = await owner.call("/api/contacts", "POST", { name: `Cliente ${run}`, phone: "6641234567" });
  const contactId = contact.json?.contact?.id ?? contact.json?.id;
  if (!contactId) throw new Error(`contacto: ${JSON.stringify(contact)}`);
  const { today } = (await owner.call("/api/bookings")).json;
  const until = new Date(Date.parse(today) + 7 * 86_400_000).toISOString().slice(0, 10);
  const { slots } = (await owner.call(`/api/calendar/availability?from=${today}&to=${until}`)).json;
  const free = slots.filter((slot) => slot.dayIso > today);
  const later = free.find((slot) => slot.dayIso === free[0].dayIso && slot.startMinutes >= free[0].startMinutes + 60);
  await owner.call("/api/bookings", "POST", { kind: "session", startUtc: free[0].startUtc, title: `Con cliente ${run}`, durationMinutes: 30, contactId });
  await owner.call("/api/bookings", "POST", { kind: "session", startUtc: later.startUtc, title: `Sin cliente ${run}`, durationMinutes: 30 });
  await page.goto(`${BASE}/bookings`, { waitUntil: "domcontentloaded" });
  if (free[0].dayIso.slice(0, 7) !== today.slice(0, 7)) await page.getByRole("button", { name: "Periodo siguiente" }).click();
  const open = async (title) => {
    await page.getByText(title).first().click();
    const detail = page.getByRole("dialog", { name: `Detalle de ${title}` });
    // En el mes, tocar la casilla abre primero la lista del día.
    if (!(await appears(detail, 3_000))) await page.getByRole("dialog").getByText(title).first().click();
    await detail.waitFor();
    return detail;
  };
  let detail = await open(`Con cliente ${run}`);
  const link = detail.getByRole("link", { name: /Escribir por WhatsApp/ });
  check("el detalle muestra el teléfono del cliente", /6641234567/.test((await link.textContent()) ?? ""), await link.textContent());
  check("y abre WhatsApp con ese número en otra pestaña", (await link.getAttribute("href")) === "https://wa.me/526641234567" && (await link.getAttribute("target")) === "_blank", await link.getAttribute("href"));
  if (SHOTS) await detail.screenshot({ path: `${SHOTS}/cita-telefono.png` });
  await detail.getByRole("button", { name: "Cerrar" }).click();
  await page.reload({ waitUntil: "domcontentloaded" });
  if (free[0].dayIso.slice(0, 7) !== today.slice(0, 7)) await page.getByRole("button", { name: "Periodo siguiente" }).click();
  detail = await open(`Sin cliente ${run}`);
  check("una cita sin cliente no muestra teléfono", (await detail.getByText("Teléfono", { exact: true }).count()) === 0);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} comprobaciones fallaron` : "\nRoles, bajas y teléfono en la cita: todo OK");
process.exit(failures ? 1 : 0);

/**
 * E2E de los títulos de los datos: en la ficha de una propiedad y en el detalle
 * de una cita se distinguen de su valor por color o negritas, y las coordenadas se guardan
 * para el mapa pero no se leen en la ficha.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true y AGENDA=on.
 * SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-titulos-ficha solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
context.setDefaultTimeout(20_000);
await context.route("**/api/events*", (route) => route.abort());
const api = async (path, method = "GET", data) => {
  const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
  return res.json();
};
await api("/api/auth/sign-up/email", "POST", { email: `titulos-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" });
await api("/api/auth/organization", "POST", { name: `ARVEO ${run}` });

const casa = `Casa en venta ${run}`;
const { product } = await api("/api/catalog", "POST", {
  name: casa, tipo: "inmueble", price: 170_000_000,
  caracteristicas: { Operación: "Venta", Calle: "Avenida De Las Aguas", Colonia: "Del. La Presa", Latitud: "32.5014766", Longitud: "-116.8568329", Recámaras: "2", Baños: "1", Autos: "2", "Código postal": "22330" },
});
const cita = `Cita en Villa del Sol ${run}`;
const probe = await context.request.post(`${BASE}/api/bookings`, {
  headers: { origin: BASE },
  data: { kind: "session", startUtc: new Date(Date.now() - 86_400_000).toISOString(), title: "sonda", durationMinutes: 30 },
});
const { slots = [] } = await probe.json();
if (!slots[0]) throw new Error(`Sin huecos libres para la cita de prueba (HTTP ${probe.status()})`);
await api("/api/bookings", "POST", { kind: "session", startUtc: slots[0].startUtc, title: cita, location: "Presencial", durationMinutes: 30 });

const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
const colorOf = (locator) => locator.first().evaluate((el) => getComputedStyle(el).color);
const EXPECTED = { light: "rgb(143, 106, 18)", dark: "rgb(224, 184, 76)" };

for (const theme of ["light", "dark"]) {
  await context.addCookies([{ name: "zorro-theme", value: theme, url: BASE }]);

  await page.goto(`${BASE}/catalog`, { waitUntil: "domcontentloaded" });
  await page.getByText(casa).first().click();
  const ficha = page.getByRole("dialog", { name: "Ficha de propiedad" });
  await ficha.getByText("Características adicionales").waitFor();
  check(`${theme}: «Recámaras» lleva el color de título`, (await colorOf(ficha.getByText("Recámaras", { exact: true }))) === EXPECTED[theme]);
  // Los datos que se corrigen tocándolos llevan su título en negritas.
  for (const label of ["Precio", "Asesor asignado", "Calle", "Código postal"]) {
    const weight = await ficha.getByText(label, { exact: true }).first().evaluate((el) => Number(getComputedStyle(el).fontWeight));
    check(`${theme}: «${label}» lleva su título en negritas`, weight >= 700, weight);
  }
  check(`${theme}: el valor conserva su color`, (await colorOf(ficha.getByText("Avenida De Las Aguas", { exact: true }))) !== EXPECTED[theme]);
  const text = await ficha.textContent();
  check(`${theme}: la ficha no muestra coordenadas`, !/latitud|longitud|32\.5014766|116\.8568329/i.test(text), text);
  await ficha.getByText("Código postal", { exact: true }).scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/propiedad-${theme}.png` });

  await page.goto(`${BASE}/bookings`, { waitUntil: "domcontentloaded" });
  const event = page.getByRole("button", { name: cita }).first();
  await event.waitFor({ state: "attached" });
  await event.click();
  const detalle = page.getByRole("dialog", { name: `Detalle de ${cita}` });
  await detalle.waitFor();
  // En la cita, cada dato va en su tarjeta: el valor arriba y su nombre, más tenue, abajo.
  for (const label of ["Contacto", "Responsable", "Lugar o modalidad", "Notas"]) {
    const [name, value] = await detalle.getByText(label, { exact: true }).evaluate((el) => [el, el.parentElement.querySelector("[data-field-value]")].map((part) => getComputedStyle(part).color));
    check(`${theme}: «${label}» de la cita se distingue de su valor`, name !== value, { name, value });
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cita-${theme}.png` });
}

const saved = (await api("/api/catalog")).products.find((item) => item.id === product.id);
check("las coordenadas siguen guardadas", saved?.caracteristicas?.Latitud === "32.5014766" && saved.caracteristicas.Longitud === "-116.8568329", saved?.caracteristicas);
check("sin errores en la página", pageErrors.length === 0, pageErrors);
await browser.close();
if (failures) process.exit(1);

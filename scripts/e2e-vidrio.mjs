/**
 * E2E del vidrio: las ventanas de formulario son translúcidas y vuelven a
 * ser sólidas al escribir en el teléfono, y las píldoras del menú siguen al
 * cursor y a la sección actual.
 *
 * Uso: APP_BASE_URL=http://localhost:3101 node scripts/e2e-vidrio.mjs
 * Requiere la app viva con ALLOW_SIGNUP=true. SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-vidrio solo puede ejecutarse contra localhost");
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
const desktop = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale });
const api = async (path, data) => {
  const res = await desktop.request.post(BASE + path, { headers: { origin: BASE }, data });
  if (!res.ok()) throw new Error(`POST ${path}: ${res.status()} ${await res.text()}`);
  return res.json();
};
await api("/api/auth/sign-up/email", { email: `vidrio-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" });
await api("/api/auth/organization", { name: `ARVEO ${run}` });
for (const name of ["Mariana Ríos", "Jorge Peña", "Lucía Cano", "Raúl Ortega", "Elena Duarte"]) {
  await api("/api/contacts", { name, isCustomer: true, phone: `55${Math.floor(1e7 + Math.random() * 8e7)}` });
}
const state = await desktop.storageState();
const phone = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 780 }, deviceScaleFactor: scale, isMobile: true, hasTouch: true, storageState: state });
const errors = [];
for (const context of [desktop, phone]) {
  context.setDefaultTimeout(30_000);
  context.setDefaultNavigationTimeout(90_000);
  await context.route("**/api/events*", (route) => route.abort());
  context.on("weberror", (error) => errors.push(error.error().message));
}
const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
const theme = (context, value) => context.addCookies([{ name: "zorro-theme", value, url: BASE }]);
const settle = (page) => page.waitForTimeout(700);

/** Transparencia del fondo, desenfoque y si quedó algún `transform`. */
const glassOf = (locator) => locator.evaluate((el) => {
  const css = getComputedStyle(el);
  const canvas = document.createElement("canvas").getContext("2d");
  canvas.fillStyle = css.backgroundColor;
  canvas.fillRect(0, 0, 1, 1);
  return { alpha: canvas.getImageData(0, 0, 1, 1).data[3] / 255, blur: css.backdropFilter, transform: css.transform };
});
const isGlass = (g) => g.alpha > 0.6 && g.alpha < 0.9 && g.blur.includes("blur") && g.transform === "none";

async function openContact(page) {
  await page.goto(`${BASE}/contacts`, { waitUntil: "domcontentloaded" });
  await page.getByText("Mariana Ríos").first().waitFor();
  const panel = page.locator(".sheet-overlay > .form-dialog-shell");
  // En el teléfono, agregar está dentro de «Opciones».
  const options = page.getByRole("button", { name: "Opciones" });
  const button = page.getByRole("button", { name: /^(nuevo|agregar)( cliente)?$/i }).first();
  // Recién cargada, la pantalla puede ignorar el primer clic: se repite hasta que abre.
  for (let tries = 0; tries < 20 && !(await panel.isVisible()); tries++) {
    if (!(await button.isVisible()) && await options.isVisible()) await options.click({ timeout: 2_000 }).catch(() => undefined);
    await button.click({ timeout: 2_000 }).catch(() => undefined);
    await page.waitForTimeout(250);
  }
  await panel.waitFor();
  await settle(page);
  return panel;
}

const page = await desktop.newPage();
for (const mode of ["light", "dark"]) {
  await theme(desktop, mode);
  const glass = await glassOf(await openContact(page));
  check(`${mode}: el formulario de contacto es de vidrio`, isGlass(glass), glass);
  await shot(page, `contacto-${mode}`);
}
await theme(desktop, "light");

// Menú lateral
await page.goto(`${BASE}/contacts`, { waitUntil: "domcontentloaded" });
const nav = page.getByRole("navigation", { name: "Secciones" });
const over = (pill, row) => page.evaluate(([p, r]) => {
  const a = document.querySelector(p).getBoundingClientRect();
  const b = [...document.querySelectorAll('nav[aria-label="Secciones"] a')].find((el) => r ? el.getAttribute("href") === r : el.ariaCurrent === "page").getBoundingClientRect();
  return { opacity: getComputedStyle(document.querySelector(p)).opacity, dy: Math.abs(a.top - b.top), dh: Math.abs(a.height - b.height) };
}, [`[data-nav-pill="${pill}"]`, row]);
const sits = (p) => p.opacity === "1" && p.dy < 1.5 && p.dh < 1.5;
await nav.locator("a").first().waitFor();
await settle(page);
check("la píldora marca la sección actual", sits(await over("active")), await over("active"));
const hrefs = await nav.locator("a[aria-label]").evaluateAll((els) => els.map((el) => el.getAttribute("href")));
for (const href of [hrefs[1], hrefs[3]]) {
  await nav.locator(`a[href="${href}"]`).hover();
  await settle(page);
  check(`la segunda píldora sigue al cursor hasta ${href}`, sits(await over("hover", href)), await over("hover", href));
}
await shot(page, "menu-cursor");
await nav.locator(`a[href="${hrefs[3]}"]`).click();
await page.waitForURL(`**${hrefs[3]}*`);
await settle(page);
check("al cambiar de sección la píldora se desliza a ella", sits(await over("active", hrefs[3])), await over("active", hrefs[3]));
await page.mouse.move(900, 500);
await settle(page);
check("sin cursor encima, la segunda píldora desaparece", (await over("hover")).opacity === "0");

await page.getByRole("button", { name: "Contraer menú lateral" }).click();
await settle(page);
check("con el menú plegado la píldora sigue en su sitio", sits(await over("active")), await over("active"));
await nav.locator("a").nth(2).hover();
await settle(page);
const sizes = await nav.locator("[data-nav-icon]").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
check("el icono bajo el cursor crece y los lejanos no", sizes[2] > 24 && sizes[1] > 18.5 && sizes[1] < sizes[2] && sizes.at(-1) < 18.5, sizes);
await shot(page, "menu-plegado");
await page.mouse.move(900, 500);
await settle(page);
const rest = await nav.locator("[data-nav-icon]").nth(2).evaluate((el) => el.getBoundingClientRect().width);
check("al salir, los iconos vuelven a su tamaño", rest < 18.5, rest);

// Teléfono
const mobile = await phone.newPage();
for (const mode of ["light", "dark"]) {
  await theme(phone, mode);
  const panel = await openContact(mobile);
  const glass = await glassOf(panel);
  check(`teléfono ${mode}: la hoja es de vidrio`, isGlass(glass), glass);
  await shot(mobile, `telefono-${mode}`);
  await panel.locator("input").first().tap();
  await settle(mobile);
  const filling = await glassOf(panel);
  check(`teléfono ${mode}: al escribir el fondo es sólido`, filling.alpha === 1, filling);
}

// Quien pide menos movimiento no espera ninguna animación.
await page.emulateMedia({ reducedMotion: "reduce" });
const still = await openContact(page);
check("con menos movimiento no hay animación", (await still.evaluate((el) => getComputedStyle(el).animationName)) === "none");

const guest = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale });
const login = await guest.newPage();
await login.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await login.locator(".zx-card").waitFor();
await settle(login);
await shot(login, "login");

check("sin errores de JavaScript", errors.length === 0, errors);
await browser.close();
console.log(failures ? `\n${failures} fallo(s)` : "\nTodo en orden");
process.exit(failures ? 1 : 0);

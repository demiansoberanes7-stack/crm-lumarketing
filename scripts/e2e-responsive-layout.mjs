/** Smoke visual del shell y del módulo de Expedientes en móvil/escritorio. */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!new Set(["localhost", "127.0.0.1", "::1"]).has(new URL(BASE).hostname)) {
  throw new Error("e2e-responsive-layout solo puede ejecutarse contra localhost");
}
const browser = await chromium.launch({
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : {}),
});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const request = context.request;
  const base = process.env.APP_BASE_URL ?? "http://localhost:3101";
  const email = "e2e@zorro.test";
  const password = "password-e2e-123";
  let auth = await request.post(`${base}/api/auth/sign-in/email`, { data: { email, password } });
  if (!auth.ok()) {
    auth = await request.post(`${base}/api/auth/sign-up/email`, {
      data: { email, password, name: "Operador E2E" },
    });
  }
  if (!auth.ok()) throw new Error(`No se pudo autenticar en el CRM local (HTTP ${auth.status()})`);

  const page = await context.newPage();
  await page.goto(`${base}/expedientes`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.locator("[data-expedientes-vacio]").waitFor({ state: "detached", timeout: 1000 }).catch(() => undefined);

  const widths = await page.locator("main").evaluate((main) => ({
    viewport: window.innerWidth,
    mainClient: main.clientWidth,
    mainScroll: main.scrollWidth,
    dossierAside: main.querySelector("aside")?.getBoundingClientRect().width ?? 0,
  }));
  if (widths.mainScroll > widths.mainClient + 2) {
    throw new Error(`Expedientes desborda el viewport móvil: ${JSON.stringify(widths)}`);
  }
  if (widths.dossierAside > widths.viewport) {
    throw new Error(`El panel de expedientes excede el ancho móvil: ${JSON.stringify(widths)}`);
  }
  console.log("✓ Expedientes no desborda el viewport móvil y usa panel de ancho adaptable");

  const mobileMenu = page.getByRole("button", { name: "Abrir menú de navegación" });
  if (!(await mobileMenu.isVisible())) throw new Error("No aparece el botón móvil del menú");
  await page.waitForTimeout(750);
  await mobileMenu.click();
  const sections = page.getByRole("navigation", { name: "Secciones" });
  if (!(await sections.isVisible())) throw new Error("El menú móvil no se abrió");
  console.log("✓ El botón global abre el menú móvil");

  const contactsLink = sections.locator('a[href="/contacts"]').first();
  await contactsLink.waitFor({ state: "visible", timeout: 15_000 });
  await contactsLink.click();
  await page.waitForURL((url) => url.pathname === "/contacts", { timeout: 15_000 });
  const menuAfterNavigation = page.getByRole("button", { name: "Abrir menú de navegación" });
  if (!(await menuAfterNavigation.isVisible())) throw new Error("El botón global desapareció al cambiar de módulo");
  await menuAfterNavigation.click();
  if (!(await page.getByRole("navigation", { name: "Secciones" }).isVisible())) {
    throw new Error("No se pudo reabrir el menú desde otro módulo");
  }
  console.log("✓ El menú sigue disponible y se puede reabrir desde otros módulos");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload({ waitUntil: "domcontentloaded", timeout: 90_000 });
  const desktopMenu = page.getByRole("button", { name: "Contraer menú lateral" });
  await desktopMenu.waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForTimeout(750);
  await desktopMenu.click();
  const expanded = await page.getByRole("button", { name: "Abrir menú lateral" })
    .waitFor({ state: "visible", timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  if (!expanded) {
    const state = await page.evaluate(() => ({
      width: window.innerWidth,
      labels: Array.from(document.querySelectorAll("header button")).map((button) => button.getAttribute("aria-label")),
    }));
    throw new Error(`El botón de escritorio no expandió el rail: ${JSON.stringify(state)}`);
  }
  console.log("✓ El icono de cabecera expande/colapsa el menú en escritorio");
} finally {
  await browser.close();
}

/** Prueba E2E de alta de un miembro desde Roles y Permisos. */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
const hostname = new URL(BASE).hostname;
if (!new Set(["localhost", "127.0.0.1", "::1"]).has(hostname)) {
  throw new Error("e2e-team-member solo puede ejecutarse contra localhost");
}

const browser = await chromium.launch({
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : {}),
});
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const request = context.request;
  const email = "e2e@zorro.test";
  const password = "password-e2e-123";
  let auth = await request.post(`${BASE}/api/auth/sign-up/email`, {
    data: { email, password, name: "Operador E2E" },
  });
  if (!auth.ok()) {
    auth = await request.post(`${BASE}/api/auth/sign-in/email`, { data: { email, password } });
  }
  if (!auth.ok()) throw new Error(`No se pudo iniciar sesión en el CRM local (HTTP ${auth.status()})`);

  const page = await context.newPage();
  await page.goto(`${BASE}/settings/roles`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  // Espera a la hidratación React antes de escribir en campos controlados; en
  // `next dev` el HTML llega antes que los handlers del cliente.
  await page.waitForFunction(() => Boolean(document.querySelector("#team-email")));
  await page.waitForTimeout(500);
  const name = `Miembro E2E ${Date.now().toString(36)}`;
  const memberEmail = `miembro-${Date.now().toString(36)}@example.test`;
  const nameInput = page.locator("#team-name");
  const emailInput = page.locator("#team-email");
  await nameInput.fill(name);
  await emailInput.fill(memberEmail);

  const capturedEmail = await emailInput.inputValue();
  if (capturedEmail !== memberEmail) {
    throw new Error(`El campo Correo no conserva lo tecleado: ${capturedEmail}`);
  }

  const tempPassword = `Temp-${Date.now().toString(36)}-Aa7!`;
  await page.locator("#team-password").fill(tempPassword);
  const inputs = {
    name: await nameInput.inputValue(),
    email: await emailInput.inputValue(),
    passwordLength: (await page.locator("#team-password").inputValue()).length,
  };
  if (await page.getByRole("button", { name: "Crear cuenta", exact: true }).isDisabled()) {
    throw new Error(`El formulario no aceptó todos los campos: ${JSON.stringify(inputs)}`);
  }
  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await page.getByText("Cuenta creada ✓", { exact: true }).waitFor({ timeout: 20_000 });
  await page.getByText(memberEmail, { exact: true }).last().waitFor({ timeout: 10_000 });
  console.log("E2E alta de miembro: correo capturado, cuenta creada y correo visible en Miembros.");
} finally {
  await browser.close();
}

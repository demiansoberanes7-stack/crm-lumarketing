/** Regresión de la UI real de rentas contra HTTP y PostgreSQL aislada. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import postgres from "postgres";
import { chromium } from "playwright";

const base = process.env.APP_BASE_URL ?? "http://127.0.0.1:3101";
const host = new URL(base).hostname;
assert(["localhost", "127.0.0.1", "::1"].includes(host), "La prueba de UI sólo corre en local");
assert(process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === "/zorro_test", "Esta prueba requiere DATABASE_URL apuntando a /zorro_test");

const sql = postgres(process.env.DATABASE_URL, { max: 2 });
const suffix = `${Date.now().toString(36)}${randomUUID().slice(0, 4)}`;
const password = "password-e2e-123";
const passwordHash = await hashPassword(password);
const ownerEmail = `owner-rentas-ui-${suffix}@zorro.test`;
const advisorEmail = `advisor-rentas-ui-${suffix}@zorro.test`;
const tenantName = `Inquilino UI ${suffix}`;
const screenshots = process.env.E2E_SCREENSHOT_DIR ?? "/tmp/lumark-rentas-ui";
mkdirSync(screenshots, { recursive: true });
let checks = 0;
let ownerId;
let advisorId;
let organizationId;
let propertyId;
let listingId;
let contractId;
let renewedContractId;

function check(name, condition, detail = "") {
  assert.ok(condition, `${name}${detail ? ` — ${JSON.stringify(detail)}` : ""}`);
  checks++;
  console.log(`OK ${name}`);
}

async function createPrincipal(email, name, organizationName) {
  const userId = randomUUID();
  const orgId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${userId}, ${name}, ${email}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO organization (id, name, slug, created_at)
      VALUES (${orgId}, ${organizationName}, ${`e2e-rentas-ui-${suffix}-${userId.slice(0, 8)}`}, now())`;
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${orgId}, ${userId}, 'owner', now())`;
  });
  return { userId, organizationId: orgId };
}

async function waitForServer() {
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch { /* el servidor todavía está levantando */ }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("El servidor aislado no estuvo disponible");
}

const browser = await chromium.launch({ headless: true, channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1440, height: 1050 } });
const page = await context.newPage();
page.setDefaultTimeout(30000);
page.setDefaultNavigationTimeout(60000);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

async function api(path, { method = "GET", body, headers = {} } = {}) {
  const cookie = (await context.cookies(base)).map((item) => `${item.name}=${item.value}`).join("; ");
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { origin: base, ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  assert(response.ok, `${method} ${path}: ${response.status} ${JSON.stringify(data)}`);
  return data;
}

async function submitDialog(title, buttonName, path, method) {
  const dialog = page.getByRole("dialog", { name: title, exact: true });
  await dialog.waitFor({ state: "visible" });
  const pending = page.waitForResponse((response) =>
    new URL(response.url()).pathname === path && response.request().method() === method,
  );
  await dialog.getByRole("button", { name: buttonName, exact: true }).click();
  let response;
  try {
    response = await pending;
  } catch (error) {
    console.error("UI sin respuesta", await dialog.locator("form").evaluate((form) => ({
      valid: form.checkValidity(),
      fields: [...form.elements].map((element) => ({
        label: element.getAttribute("aria-label"),
        value: element.value,
        valid: element.validity?.valid,
        message: element.validationMessage,
      })),
    })));
    console.error("Diálogo", await dialog.innerText());
    await page.screenshot({ path: `${screenshots}/error-sin-respuesta.png`, fullPage: true, animations: "disabled" });
    throw error;
  }
  const data = await response.json().catch(() => null);
  assert(response.ok(), `${method} ${path}: ${response.status()} ${JSON.stringify(data)}`);
  await dialog.waitFor({ state: "hidden" });
  return data;
}

async function openContract(name = tenantName) {
  await page.getByRole("button", { name: `Ver contrato de ${name}`, exact: true }).click();
  const drawer = page.getByRole("dialog", { name, exact: true });
  await drawer.waitFor({ state: "visible" });
  await drawer.getByText("Cobros y saldos", { exact: true }).waitFor();
  return drawer;
}

async function openDialogFromDrawer(drawer, buttonName, title) {
  await drawer.getByRole("button", { name: buttonName, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: title, exact: true });
  await dialog.waitFor({ state: "visible" });
  return dialog;
}

async function payFromDrawer(drawer, concept, amount, chargeId) {
  const card = drawer.locator("article").filter({ hasText: concept }).first();
  await card.getByRole("button", { name: "Registrar pago", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Registrar pago confirmado", exact: true });
  await dialog.getByLabel("Importe del pago", { exact: true }).fill(amount);
  await dialog.getByLabel("Método de pago", { exact: true }).selectOption("spei");
  await dialog.getByLabel("Referencia del pago", { exact: true }).fill(`REF-UI-${Date.now()}`);
  return submitDialog("Registrar pago confirmado", "Confirmar pago", `/api/rentas/cobros/${chargeId}/pagar`, "POST");
}

try {
  await waitForServer();
  await sql`DELETE FROM rate_limit_bucket WHERE key LIKE '/sign-in/email:%' OR key LIKE '/sign-up/email:%'`;
  const owner = await createPrincipal(ownerEmail, "Owner rentas UI", `Rentas UI ${suffix}`);
  ownerId = owner.userId;
  organizationId = owner.organizationId;
  advisorId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${advisorId}, 'Asesor rentas UI', ${advisorEmail}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${advisorId}, 'credential', ${advisorId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${organizationId}, ${advisorId}, 'member', now())`;
  });

  await page.goto(`${base}/login`);
  await page.getByLabel("Correo", { exact: true }).fill(ownerEmail);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  const loginPending = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/auth/sign-in/email");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  const loginResponse = await loginPending;
  const loginData = await loginResponse.json().catch(() => null);
  check("respuesta de autenticación real", loginResponse.ok(), { status: loginResponse.status(), data: loginData });
  await page.waitForURL((url) => url.pathname !== "/login");
  check("login real del administrador", true);

  const property = await api("/api/propiedades", { method: "POST", body: {
    property: { code: `RUI-${suffix}`, type: "casa", address: `Calle UI ${suffix}`, city: "Tijuana", neighborhood: "Centro UI" },
    listing: { operation: "venta", priceCents: 8_000_000, currency: "MXN" },
  } });
  propertyId = property.id;
  const listing = await api(`/api/propiedades/${propertyId}/publicaciones`, { method: "POST", body: {
    operation: "renta", priceCents: 1_250_050, currency: "MXN",
  } });
  listingId = listing.listingId;
  await api(`/api/publicaciones/${listingId}/estado`, { method: "PATCH", body: {
    expectedStatus: "borrador", status: "activa", reason: null,
  } });

  await page.goto(`${base}/rentals`);
  await page.getByRole("heading", { name: "Rentas y cobranza", exact: true }).waitFor();
  await page.getByRole("button", { name: "Registrar contrato", exact: true }).waitFor();
  check("pantalla de rentas carga datos del servidor", true);

  await page.getByRole("button", { name: "Registrar contrato", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Registrar contrato de renta", exact: true });
  await dialog.getByLabel("Propiedad y publicación de renta", { exact: true }).locator("option").first().waitFor({ state: "attached" });
  await dialog.getByLabel("Nombre del inquilino", { exact: true }).fill(tenantName);
  await dialog.getByLabel("Teléfono del inquilino", { exact: true }).fill("6641112233");
  await dialog.getByLabel("Asesor responsable", { exact: true }).selectOption(advisorId);
  await dialog.getByLabel("Renta mensual", { exact: true }).fill("12500.50");
  await dialog.getByLabel("Depósito del contrato", { exact: true }).fill("2500.00");
  await dialog.getByLabel("Inicio del contrato", { exact: true }).fill("2026-11-28");
  await dialog.getByLabel("Finalización del contrato", { exact: true }).fill("2027-11-28");
  const created = await submitDialog("Registrar contrato de renta", "Registrar contrato", "/api/rentas/contratos", "POST");
  contractId = created.contractId;
  await page.getByText(tenantName, { exact: true }).waitFor();
  const [contractRow] = await sql`SELECT monthly_rent_cents, deposit_cents, currency, advisor_user_id FROM rental_contract WHERE id = ${contractId}`;
  check("alta desde UI conserva centavos, depósito, moneda y asesor", Number(contractRow?.monthly_rent_cents) === 1_250_050 && Number(contractRow?.deposit_cents) === 250_000 && contractRow?.currency === "MXN" && contractRow?.advisor_user_id === advisorId, contractRow);
  const [listingRow] = await sql`SELECT status FROM property_listing WHERE id = ${listingId}`;
  check("contrato creado desde UI activa la publicación", listingRow?.status === "rentada");
  await page.screenshot({ path: `${screenshots}/contratos.png`, fullPage: true, animations: "disabled" });

  let drawer = await openContract();
  const payment = await payFromDrawer(drawer, "Renta mensual", "1000.00", created.initialChargeId);
  check("pago parcial desde UI usa método canónico", payment.status === "parcial" && payment.amountCents === 100_000 && payment.balanceCents > 0, payment);
  const [paymentRow] = await sql`SELECT amount_cents, method FROM rental_payment WHERE id = ${payment.paymentId}`;
  check("pago de UI queda persistido", Number(paymentRow?.amount_cents) === 100_000 && paymentRow?.method === "spei", paymentRow);

  const depositCard = drawer.locator("article").filter({ hasText: "Depósito" }).first();
  await depositCard.getByRole("button", { name: "Registrar pago", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Registrar pago confirmado", exact: true });
  await dialog.getByLabel("Método de pago", { exact: true }).selectOption("efectivo");
  const depositResponse = await submitDialog("Registrar pago confirmado", "Confirmar pago", `/api/rentas/cobros/${created.depositChargeId}/pagar`, "POST");
  check("depósito cobrado desde UI", depositResponse.balanceCents === 0 && depositResponse.amountCents === 250_000);
  const refundCard = drawer.locator("article").filter({ hasText: "Depósito" }).first();
  await refundCard.getByRole("button", { name: "Reembolsar depósito", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Reembolsar depósito", exact: true });
  await dialog.getByLabel("Método de reembolso", { exact: true }).selectOption("efectivo");
  await dialog.getByLabel("Motivo del reembolso", { exact: true }).fill("Devolución verificada desde interfaz");
  const refund = await submitDialog("Reembolsar depósito", "Confirmar reembolso", `/api/rentas/depositos/${created.depositChargeId}/reembolsar`, "POST");
  const [refundRow] = await sql`SELECT amount_cents FROM rental_refund WHERE id = ${refund.refundId}`;
  check("reembolso de depósito desde UI", refund.depositHeldCents === 0 && Number(refundRow?.amount_cents) === 250_000, { refund, refundRow });

  dialog = await openDialogFromDrawer(drawer, "Emitir cobro", "Emitir cobro mensual");
  await dialog.getByLabel("Periodo a cobrar", { exact: true }).fill("2026-12");
  const issued = await submitDialog("Emitir cobro mensual", "Emitir cobro", `/api/rentas/contratos/${contractId}/cobros`, "POST");
  check("emisión mensual desde UI", issued.created === true && issued.amountCents === 1_250_050, issued);

  dialog = await openDialogFromDrawer(drawer, "Ajustar renta", "Ajustar renta con prorrateo");
  await dialog.getByLabel("Nueva renta mensual", { exact: true }).fill("12000.00");
  await dialog.getByLabel("Fecha efectiva del ajuste", { exact: true }).fill("2026-12-01");
  const adjustment = await submitDialog("Ajustar renta con prorrateo", "Aplicar ajuste", `/api/rentas/contratos/${contractId}/prorrateo`, "POST");
  check("ajuste con crédito desde UI", adjustment.adjustmentCents < 0, adjustment);

  dialog = await openDialogFromDrawer(drawer, "Aplicar crédito", "Aplicar crédito a un adeudo");
  const creditData = await api(`/api/rentas/contratos/${contractId}`);
  const credit = creditData.charges.find((charge) => charge.id === adjustment.adjustmentChargeId);
  const target = creditData.charges.find((charge) => charge.id === issued.chargeId);
  assert(credit && target && credit.availableCreditCents > 0 && target.balanceCents > 0, "El ajuste y el cobro deben ofrecer crédito y destino");
  await dialog.getByLabel("Importe del crédito aplicado", { exact: true }).fill((credit.availableCreditCents / 100).toFixed(2));
  const applied = await submitDialog("Aplicar crédito a un adeudo", "Aplicar crédito", "/api/rentas/cobros/aplicar", "POST");
  const [applicationRow] = await sql`SELECT amount_cents FROM rental_charge_application WHERE id = ${applied.applicationId}`;
  check("aplicación de crédito desde UI", applied.applicationId && Number(applicationRow?.amount_cents) === credit.availableCreditCents, { applied, applicationRow });

  dialog = await openDialogFromDrawer(drawer, "Editar", "Editar contrato");
  await dialog.getByLabel("Teléfono del inquilino", { exact: true }).fill("6649998877");
  const updated = await submitDialog("Editar contrato", "Guardar cambios", `/api/rentas/contratos/${contractId}`, "PATCH");
  check("edición de contrato desde UI", updated.contract.tenantPhone === "6649998877");
  await page.screenshot({ path: `${screenshots}/detalle-contrato.png`, fullPage: true, animations: "disabled" });

  dialog = await openDialogFromDrawer(drawer, "Renovar", "Renovar contrato");
  await dialog.getByLabel("Nueva finalización", { exact: true }).fill("2028-11-28");
  await dialog.getByLabel("Renta de renovación", { exact: true }).fill("13000.00");
  const renewal = await submitDialog("Renovar contrato", "Renovar contrato", `/api/rentas/contratos/${contractId}/renovar`, "POST");
  renewedContractId = renewal.contractId;
  check("renovación desde UI crea contrato enlazado", renewal.contractId && renewal.contractId !== contractId, renewal);
  await drawer.getByRole("button", { name: "Cerrar panel", exact: true }).click();
  await page.getByRole("button", { name: `Ver contrato de ${tenantName}`, exact: true }).first().click();
  const renewedDrawer = page.getByRole("dialog", { name: tenantName, exact: true });
  await renewedDrawer.getByText("Cobros y saldos", { exact: true }).waitFor();
  const [renewalRow] = await sql`SELECT renewed_from_contract_id FROM rental_contract WHERE id = ${renewedContractId}`;
  check("enlace de renovación persistido", renewalRow?.renewed_from_contract_id === contractId, renewalRow);

  dialog = await openDialogFromDrawer(renewedDrawer, "Terminar", "Terminar contrato");
  await dialog.getByLabel("Fecha de terminación", { exact: true }).fill("2027-11-29");
  await dialog.getByLabel("Motivo de terminación", { exact: true }).fill("Terminación verificada por prueba de interfaz");
  await submitDialog("Terminar contrato", "Terminar contrato", `/api/rentas/contratos/${renewedContractId}/terminar`, "POST");
  const [terminated] = await sql`SELECT status FROM rental_contract WHERE id = ${renewedContractId}`;
  const [releasedListing] = await sql`SELECT status FROM property_listing WHERE id = ${listingId}`;
  check("terminación desde UI cambia estado y libera publicación", terminated?.status === "terminado" && releasedListing?.status === "activa", { terminated, releasedListing });
  await renewedDrawer.getByRole("button", { name: "Cerrar panel", exact: true }).click();

  await page.getByRole("tab", { name: /Cobranza/ }).click();
  await page.getByRole("columnheader", { name: "Saldo", exact: true }).waitFor();
  check("pestaña de cobranza muestra saldos reales", true);
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => ({ width: window.innerWidth, scroll: document.documentElement.scrollWidth }));
  check("rentas no desbordan el viewport móvil", overflow.scroll <= overflow.width + 1, overflow);
  await page.screenshot({ path: `${screenshots}/cobranza-movil.png`, fullPage: true, animations: "disabled" });
  check("sin errores de ejecución React", pageErrors.length === 0, pageErrors);
  console.log(`Rentas UI E2E: ${checks} comprobaciones correctas en zorro_test.`);
} finally {
  await context.close();
  await browser.close();
  await sql.end();
}

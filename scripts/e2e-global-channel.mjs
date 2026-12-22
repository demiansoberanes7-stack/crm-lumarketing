/**
 * Monitoreo y Conexión Web (Multi-Instancia) de punta a punta. Guion: tests/e2e/us-conexion-web.md
 *
 * Requiere una BD de pruebas VACÍA (la primera cuenta crea la instancia principal),
 * GLOBAL_CHANNEL=on, ALLOW_SIGNUP=true y los mocks de WhatsApp. SCREENSHOT_DIR guarda la captura del panel.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!new Set(["localhost", "127.0.0.1", "[::1]"]).has(new URL(BASE).hostname)) {
  throw new Error("e2e-global-channel solo puede ejecutarse contra localhost");
}

let failures = 0;
function check(name, ok, details) {
  if (!ok) failures++;
  console.log(`${ok ? "  OK  " : "  FAIL"} ${name}${ok || details === undefined ? "" : ` — ${JSON.stringify(details)}`}`);
}

const PASSWORD = "password-e2e-123";
const PANEL = "/api/settings/global-channel";
const V1 = "/api/lumark-connect/v1";

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}
);

async function user(email, signUp) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 2 });
  const call = async (path, method = "GET", data) => {
    const response = await context.request.fetch(`${BASE}${path}`, { method, data, headers: { origin: BASE } });
    return { status: response.status(), json: await response.json().catch(() => null) };
  };
  const auth = await call(`/api/auth/${signUp ? "sign-up" : "sign-in"}/email`, "POST", {
    email, password: PASSWORD, ...(signUp ? { name: email.split("@")[0] } : {}),
  });
  if (auth.status !== 200) throw new Error(`Sin sesión para ${email}: ${JSON.stringify(auth)}`);
  return { context, call };
}

async function channel(path, credentials, { method = "GET", body, headers } = {}) {
  const response = await fetch(`${BASE}${V1}${path}`, {
    method,
    headers: {
      "x-channel-key": credentials.key,
      "x-channel-password": credentials.password,
      "x-site-origin": "https://web.example.test",
      "content-type": "application/json",
      ...headers,
    },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, json: await response.json().catch(() => null) };
}

const ids = (inventory) => (inventory.json?.instances ?? []).flatMap((i) => i.properties.map((p) => p.id));

try {
  const owner = await user("e2e@zorro.test", true);
  const property = async (session, name, extra = {}) => {
    const created = await session.call("/api/catalog", "POST", {
      name, tipo: "inmueble", price: 250_000_000,
      caracteristicas: { Operación: "Venta", Ciudad: "Morelia", Propietario: "PRIVADO-E2E" }, ...extra,
    });
    if (!created.json?.product?.id) throw new Error(`No se creó ${name}: ${JSON.stringify(created)}`);
    return created.json.product.id;
  };
  const a1 = await property(owner, "Romano E2E");
  const a2 = await property(owner, "Calina E2E");
  const sold = await property(owner, "Vendida E2E", { estado: "vendido" });
  const connected = await owner.call("/api/settings/whatsapp", "PUT", {
    wabaId: "waba-global", phoneNumberId: "pn-global", token: "token-e2e-valido",
  });
  if (connected.status !== 200) throw new Error(`WhatsApp no conectó: ${JSON.stringify(connected)}`);
  for (const role of ["admin", "member"]) {
    const created = await owner.call("/api/settings/team", "POST", { name: role, email: `${role}@zorro.test`, password: PASSWORD, role });
    if (created.status !== 201) throw new Error(`No se creó ${role}: ${JSON.stringify(created)}`);
  }
  const second = await user("segunda@zorro.test", true);
  await second.call("/api/auth/organization", "POST", { name: "Segunda Instancia" });
  const b1 = await property(second, "Ventura E2E");
  const bProduct = await property(second, "Silla E2E", { tipo: "producto" });
  const admin = await user("admin@zorro.test");
  const member = await user("member@zorro.test");

  console.log("Acceso al panel");
  check("propietario de la principal entra", (await owner.call(PANEL)).status === 200);
  check("administrador de la principal entra", (await admin.call(PANEL)).status === 200);
  check("miembro de la principal recibe 403", (await member.call(PANEL)).status === 403);
  check("propietario de otra instancia recibe 403", (await second.call(PANEL)).status === 403);
  check("otra instancia no puede crear canales", (await second.call(PANEL, "POST", { name: "Intruso", siteUrl: "https://x.test" })).status === 403);
  const anonymous = await fetch(`${BASE}${PANEL}`, { redirect: "manual" });
  check("sin sesión no entra", anonymous.status === 401, anonymous.status);

  console.log("Panel en el navegador");
  const page = await admin.context.newPage();
  const consoleErrors = [];
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto(`${BASE}/settings/monitoreo-web`);
  await page.getByText("Aún no hay sitios conectados.").waitFor();
  await page.locator("#channel-name").fill("Portafolio Web Principal");
  await page.locator("#channel-url").fill("https://web.example.test");
  await page.getByRole("button", { name: "Crear conexión" }).click();
  const secrets = page.getByRole("status").filter({ hasText: "Credenciales de" });
  await secrets.waitFor();
  const [key, password] = await secrets.locator("code").allTextContents();
  const credentials = { key, password };
  check("muestra la clave lmk_global_ y la contraseña una vez", key.startsWith("lmk_global_") && password.length >= 10);
  await page.getByRole("button", { name: "Ya las guardé" }).click();
  const row = page.locator("[data-channel-status]");
  check("nace Activo y sin sincronizar", (await row.innerText()).includes("Activo") && (await row.innerText()).includes("Sin sincronizar"));
  const listed = await owner.call(PANEL);
  const channelId = listed.json.channels[0].id;
  check("la lista no devuelve clave, contraseña ni huellas", !/hash/i.test(JSON.stringify(listed.json)) && !JSON.stringify(listed.json).includes(password) && !JSON.stringify(listed.json).includes(key));

  console.log("Inventario");
  check("sin credenciales: 401", (await fetch(`${BASE}${V1}/global-channel/inventory`)).status === 401);
  check("contraseña incorrecta: 401", (await channel("/global-channel/inventory", { key, password: "incorrecta-123" })).status === 401);
  let inventory = await channel("/global-channel/inventory", credentials);
  check("entrega las dos instancias", inventory.status === 200 && inventory.json.ok && inventory.json.instances.length === 2, inventory);
  check("entrega solo lo publicado", [a1, a2, b1].every((id) => ids(inventory).includes(id)) && !ids(inventory).includes(sold), ids(inventory));
  check("un producto no se publica solo", !ids(inventory).includes(bProduct));
  check("entrega el WhatsApp de la instancia principal", /^\d{11,15}$/.test(inventory.json.whatsapp ?? ""), inventory.json.whatsapp);
  check("el precio va en pesos", inventory.json.instances[0].properties[0].precio === 2_500_000);
  check("no filtra datos del propietario", !JSON.stringify(inventory.json).includes("PRIVADO-E2E"));
  const bearer = await fetch(`${BASE}${V1}/global-channel/inventory`, { headers: { authorization: `Bearer ${key}`, "x-channel-password": password } });
  check("acepta Authorization: Bearer", bearer.status === 200);
  const team = await channel("/team", credentials);
  check("team responde sin exponer correos de acceso", team.status === 200 && !JSON.stringify(team.json).includes("@zorro.test"), team);

  console.log("Selección");
  await page.reload();
  check("el monitoreo muestra origen y totales", /https:\/\/web\.example\.test[\s\S]*2\s+3/.test(await row.innerText()), await row.innerText());
  await page.getByRole("button", { name: "Elegir inventario" }).click();
  await page.locator("[data-instance] summary").first().click();
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/panel-monitoreo-web.png`, fullPage: true });
  await page.getByLabel("Romano E2E").click();
  await page.getByText("1 de 2 en la web").waitFor();
  inventory = await channel("/global-channel/inventory", credentials);
  check("quitar una propiedad la retira", !ids(inventory).includes(a1) && ids(inventory).includes(a2), ids(inventory));
  const orgB = inventory.json.instances.find((i) => i.properties.some((p) => p.id === b1)).id;
  await page.locator(`[data-instance="${orgB}"] input`).first().click();
  await page.locator(`[data-instance="${orgB}"]`).getByText("0 de 2 en la web").waitFor();
  inventory = await channel("/global-channel/inventory", credentials);
  check("quitar una instancia la retira completa", inventory.json.instances.every((i) => i.id !== orgB));
  await admin.call(`${PANEL}/${channelId}/inventory`, "PUT", { organizationId: orgB, productId: b1, included: true });
  inventory = await channel("/global-channel/inventory", credentials);
  check("se puede agregar una sola propiedad de una instancia quitada", ids(inventory).includes(b1));
  await admin.call(`${PANEL}/${channelId}/inventory`, "PUT", { organizationId: orgB, included: true });

  console.log("Selección desde el sitio");
  const select = (body) => channel("/global-channel/selection", credentials, { method: "PUT", body });
  const listing = await channel("/global-channel/selection", credentials);
  check("el sitio ve también lo que está apagado", JSON.stringify(listing.json).includes(bProduct) && JSON.stringify(listing.json).includes(a1));
  check("el sitio enciende un producto", (await select({ organizationId: orgB, productId: bProduct, included: true })).status === 200 &&
    ids(await channel("/global-channel/inventory", credentials)).includes(bProduct));
  const panelView = await admin.call(`${PANEL}/${channelId}/inventory`);
  check("el panel del CRM muestra el mismo cambio", panelView.json.instances.flatMap((i) => i.properties).find((p) => p.id === bProduct)?.included === true);
  check("no acepta un artículo de otra instancia", (await select({ organizationId: orgB, productId: a1, included: true })).status === 404);
  check("sin contraseña no se cambia la selección",
    (await channel("/global-channel/selection", { key, password: "incorrecta-123" }, { method: "PUT", body: { organizationId: orgB, included: false } })).status === 401);

  console.log("Solicitudes");
  const post = (body, path = "/clients") => channel(path, credentials, { method: "POST", body });
  const contacts = async (session) => (await session.call("/api/contacts")).json?.contacts ?? [];
  const find = async (session, digits) => (await contacts(session)).filter((c) => c.phone?.includes(digits));
  const lead = {
    name: "Juan Pérez", phone: "55 1234 5678", email: "juan@example.com", leadType: "propiedad", creditType: "Infonavit",
    budget: "$3,000,000", zoneOfInterest: "Altozano", source: "landing-grupo-eleva", propertyId: b1, requestId: "e2e-solicitud-1",
  };
  check("propiedad: 201", (await post(lead)).status === 201);
  const saved = await find(owner, "5512345678");
  check("llega solo a la instancia principal", saved.length === 1 && (await find(second, "5512345678")).length === 0, saved);
  const detail = await owner.call(`/api/contacts/${saved[0]?.id}`);
  const text = JSON.stringify([detail.json, (await owner.call(`/api/contacts/${saved[0]?.id}/notes`)).json]);
  check("guarda correo, crédito, presupuesto, zona y propiedad", ["juan@example.com", "Infonavit", "$3,000,000", "Altozano", "Ventura E2E (Segunda Instancia)"].every((v) => text.includes(v)), text.slice(0, 900));
  const retry = await post(lead);
  check("reintentar el mismo envío no lo duplica", retry.status === 200 && retry.json.duplicate === true, retry);
  check("mismo teléfono con otra solicitud no duplica al cliente",
    (await post({ ...lead, requestId: "e2e-solicitud-2" })).status === 201 && (await find(owner, "5512345678")).length === 1);
  const burst = await Promise.all([1, 2, 3, 4].map(() => post({ ...lead, phone: "5511112222", requestId: "e2e-solicitud-3" })));
  check("cuatro envíos simultáneos crean un solo cliente", burst.filter((r) => r.status === 201).length === 1 && (await find(owner, "5511112222")).length === 1, burst.map((r) => r.status));
  check("asesoría sin correo por el alias /contacts: 201",
    (await post({ name: "Ana", phone: "4431112233", leadType: "asesoria_gratuita", notes: "Orientación de crédito" }, "/contacts")).status === 201);
  check("la asesoría llega a la principal", (await find(owner, "4431112233")).length === 1);
  const invalid = await post({ ...lead, phone: "123", requestId: "e2e-solicitud-4" });
  check("teléfono inválido se rechaza", [400, 422].includes(invalid.status), invalid);

  console.log("Pausar, reactivar, regenerar y revocar");
  const button = (name) => page.getByRole("button", { name, exact: true }).click();
  await button("Pausar");
  await page.locator('[data-channel-status="pausado"]').waitFor();
  check("pausado: 403 en inventario", (await channel("/global-channel/inventory", credentials)).status === 403);
  check("pausado: 403 en solicitudes", (await post({ ...lead, requestId: "e2e-solicitud-5" })).status === 403);
  await button("Reactivar");
  await page.locator('[data-channel-status="activo"]').waitFor();
  check("reactivado: 200", (await channel("/global-channel/inventory", credentials)).status === 200);
  await button("Regenerar contraseña");
  const renewed = page.getByRole("status").filter({ hasText: "Contraseña nueva" });
  await renewed.waitFor();
  const newPassword = await renewed.locator("code").innerText();
  check("la contraseña anterior deja de servir", (await channel("/global-channel/inventory", credentials)).status === 401);
  check("la nueva sirve", (await channel("/global-channel/inventory", { key, password: newPassword })).status === 200);
  await button("Revocar");
  await page.locator('[data-channel-status="revocado"]').waitFor();
  check("revocado: 403", (await channel("/global-channel/inventory", { key, password: newPassword })).status === 403);
  check("revocado no se reactiva", (await owner.call(`${PANEL}/${channelId}`, "PATCH", { action: "reactivar" })).status === 409);
  check("sin errores en el navegador", consoleErrors.length === 0, consoleErrors);

  const memberPage = await member.context.newPage();
  await memberPage.goto(`${BASE}/settings/monitoreo-web`);
  check("el miembro no ve el módulo", (await memberPage.locator("[data-global-channel]").count()) === 0);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} comprobaciones fallaron` : "\nTodo verde");
process.exitCode = failures ? 1 : 0;

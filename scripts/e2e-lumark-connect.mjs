/**
 * Prueba E2E de Lumark Connect contra una instancia real del CRM.
 * Requiere: app en http://localhost:3100 con un owner autenticado y BD local.
 * Las credenciales de sesión se leen de cookies exportadas por el operador.
 */
const BASE = process.env.CONNECT_BASE_URL ?? "http://localhost:3100";
const COOKIE = process.env.CONNECT_SESSION_COOKIE ?? "";
const results = [];

function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "APROBADA" : "FALLIDA"}: ${name}${detail ? ` — ${detail}` : ""}`);
}

async function send(method, path, body, headers = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function get(path, headers = {}) {
  const res = await fetch(BASE + path, { headers, redirect: "manual" });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

let cookie = COOKIE;
if (!cookie) {
  const email = process.env.CONNECT_EMAIL ?? "demo@lumark.mx";
  const password = process.env.CONNECT_PASSWORD ?? "";
  if (password) {
    const res = await fetch(`${BASE}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify({ email, password }),
    });
    const setCookie = res.headers.getSetCookie?.() ?? [];
    cookie = setCookie.map((c) => c.split(";")[0]).join("; ");
    check("Inicio de sesión del operador", Boolean(cookie), `HTTP ${res.status}`);
  }
}
const sessionHeaders = cookie ? { cookie } : {};

const unauth = await get("/api/settings/integrations", sessionHeaders);
check("Panel de integraciones accesible con sesión", unauth.status === 200, `HTTP ${unauth.status}`);

const created = await send("POST", "/api/settings/integrations", {
  name: "E2E Lumark Connect",
  siteUrl: "https://ejemplo-prueba.test",
  environment: "pruebas",
  permissions: ["inventory.read", "property.read", "photo.read", "price.read", "features.read", "webhook.receive"],
  fields: ["id", "name", "descripcion", "precio", "fotoPrincipal", "caracteristicas"],
}, sessionHeaders);
const creds = created.body.credentials ?? {};
check("Creación de integración y credenciales", created.status === 201 && Boolean(creds.apiKey && creds.apiSecret && creds.webhookSecret), `HTTP ${created.status}`);

const bad = await get("/api/connect/v1/inventory", { "x-api-key": "lmk_live_invalida", "x-api-secret": "invalida" });
check("Rechazo de credenciales inválidas", bad.status === 401, `HTTP ${bad.status}`);

const keyHeaders = creds.apiKey ? { "x-api-key": creds.apiKey, "x-api-secret": creds.apiSecret } : {};
const list = await get("/api/connect/v1/inventory?limit=10", keyHeaders);
check("GET inventario real", list.status === 200 && Array.isArray(list.body.data), `HTTP ${list.status}, ${list.body.data?.length ?? 0} propiedades`);
check("Sin campos privados", JSON.stringify(list.body).indexOf("costSummary") === -1 && JSON.stringify(list.body).indexOf("organizationId") === -1);

const id = list.body.data?.[0]?.id ?? "";
if (id) {
  const detail = await get(`/api/connect/v1/inventory/${encodeURIComponent(id)}`, keyHeaders);
  check("GET ficha individual", detail.status === 200 && detail.body.data?.id === id, `HTTP ${detail.status}`);
}



if (creds.apiKey) {
  const configured = await fetch(BASE + "/api/settings/integrations", {
    method: "PATCH",
    headers: { "content-type": "application/json", ...sessionHeaders },
    body: JSON.stringify({ integrationId: created.body.integration?.id, webhookUrl: "http://localhost:3100/api/connect/v1/webhooks/" + created.body.integration?.id }),
  });
  check("Registro de URL de webhook", configured.status === 200, `HTTP ${configured.status}`);
  const configuredBody = await configured.json().catch(() => ({}));
  if (configuredBody.webhookSecret) creds.webhookSecret = configuredBody.webhookSecret;
  console.log("secreto de firma disponible:", Boolean(creds.webhookSecret));
  const { createHmac } = await import("node:crypto");
  const whEvent = "propiedad.actualizada";
const body = JSON.stringify({ event: whEvent, data: { id: "cat_test" } });
  const ts = String(Math.floor(Date.now() / 1000));
  console.log("longitud secreto:", creds.webhookSecret.length, "evento:", whEvent);
  const signature = "sha256=" + createHmac("sha256", creds.webhookSecret).update(`${ts}.${body}`).digest("hex");
  const delivery = `e2e-${Date.now()}`;
  const whHeaders = {
    "content-type": "application/json",
    "x-api-key": creds.apiKey,
    "x-lumark-timestamp": ts,
    "x-lumark-signature": signature,
    "x-lumark-event": whEvent,
    "x-lumark-delivery": delivery,
  };
  const id = created.body.integration?.id ?? "";
  const okWebhook = await fetch(`${BASE}/api/connect/v1/webhooks/${id}`, { method: "POST", headers: whHeaders, body });
  check("Webhook firmado aceptado", okWebhook.status === 202 || okWebhook.status === 200, `HTTP ${okWebhook.status}`);
  const badWebhook = await fetch(`${BASE}/api/connect/v1/webhooks/${id}`, { method: "POST", headers: { ...whHeaders, "x-lumark-signature": "sha256=bad" }, body });
  check("Webhook con firma inválida rechazado", badWebhook.status === 401, `HTTP ${badWebhook.status}`);
  const dup = await fetch(`${BASE}/api/connect/v1/webhooks/${id}`, { method: "POST", headers: whHeaders, body });
  const dupBody = await dup.json().catch(() => ({}));
  check("Evento duplicado identificado", dupBody.duplicate === true, JSON.stringify(dupBody));
}

const revoked = await send("PUT", "/api/settings/integrations", { integrationId: created.body.integration?.id, action: "revocar" }, sessionHeaders);
check("Revocación de credenciales", revoked.status === 201 || revoked.status === 200, `HTTP ${revoked.status}`);
const afterRevoke = await get("/api/connect/v1/inventory", keyHeaders);
check("Credencial revocada deja de funcionar", afterRevoke.status === 401, `HTTP ${afterRevoke.status}`);


const failed = results.filter((r) => !r.ok);
console.log(`\nResultado: ${results.length - failed.length}/${results.length} aprobadas`);
if (failed.length) process.exit(1);

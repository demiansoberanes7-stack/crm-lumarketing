/**
 * Prueba E2E de Lumark Connect contra una instancia real del CRM.
 * Requiere: app en http://localhost:3100 con un owner autenticado y BD local.
 * Las credenciales de sesión se leen de cookies exportadas por el operador.
 */
import http from "node:http";
const BASE = process.env.CONNECT_BASE_URL ?? "http://localhost:3100";
const sink = http.createServer((_req, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end('{"ok":true}'); });
await new Promise((resolve) => sink.listen(3999, "127.0.0.1", resolve));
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
check("Creación de integración con URL + API Key", created.status === 201 && Boolean(creds.apiKey), `HTTP ${created.status}`);

const keyHeaders = creds.apiKey ? { "x-api-key": creds.apiKey } : {};
const handshake = await get("/api/connect/v1/integrations", keyHeaders);
check("Handshake con URL + API Key", handshake.status === 200 && handshake.body.protocol === "lumark-connect" && Boolean(handshake.body.apiVersion) && Array.isArray(handshake.body.capabilities), `HTTP ${handshake.status}, API ${handshake.body.apiVersion ?? "—"}`);
check("Descubrimiento de endpoints y permisos", Boolean(handshake.body.endpoints?.inventory) && Array.isArray(handshake.body.integration?.permissions), `HTTP ${handshake.status}`);

const report = await send("POST", "/api/connect/v1/report", { pluginVersion: "2.0.0", properties: 1, syncedAt: new Date().toISOString() }, keyHeaders);
check("Reporte de sincronización desde WordPress", report.status === 200, `HTTP ${report.status}`);

const bad = await get("/api/connect/v1/inventory", { "x-api-key": "lmk_live_invalida" });
check("Rechazo de credenciales inválidas", bad.status === 401, `HTTP ${bad.status}`);

const list = await get("/api/connect/v1/inventory?limit=10", keyHeaders);
check("GET inventario real", list.status === 200 && Array.isArray(list.body.data), `HTTP ${list.status}, ${list.body.data?.length ?? 0} propiedades`);
check("Sin campos privados", JSON.stringify(list.body).indexOf("costSummary") === -1 && JSON.stringify(list.body).indexOf("organizationId") === -1);

const id = list.body.data?.[0]?.id ?? "";
if (id) {
  const detail = await get(`/api/connect/v1/inventory/${encodeURIComponent(id)}`, keyHeaders);
  check("GET ficha individual", detail.status === 200 && detail.body.data?.id === id, `HTTP ${detail.status}`);
}



if (creds.apiKey) {
  const configured = await fetch(BASE + "/api/connect/v1/webhooks/register", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": creds.apiKey },
    body: JSON.stringify({
      url: "http://localhost:3999/lumark/receive",
      events: ["propiedad.actualizada", "webhook.prueba"],
      pluginVersion: "e2e",
      siteUrl: "https://ejemplo-prueba.test",
    }),
  });
  check("Registro automático de webhook", configured.status === 200, `HTTP ${configured.status}`);
  const configuredBody = await configured.json().catch(() => ({}));
  creds.webhookSecret = configuredBody.webhookSecret ?? "";
  console.log("secreto de firma disponible:", Boolean(creds.webhookSecret));
  const { createHmac } = await import("node:crypto");
  const whEvent = "propiedad.actualizada";
  const body = JSON.stringify({ event: whEvent, data: { id: "cat_test" } });
  const ts = String(Math.floor(Date.now() / 1000));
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


sink.close();
const failed = results.filter((r) => !r.ok);
console.log(`\nResultado: ${results.length - failed.length}/${results.length} aprobadas`);
if (failed.length) process.exit(1);

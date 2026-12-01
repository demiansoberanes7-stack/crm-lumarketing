import { createHmac } from "node:crypto";
const BASE = process.env.CONNECT_BASE_URL ?? "http://localhost:3100";
const KEY = process.env.CONNECT_API_KEY ?? "";
const SECRET = process.env.CONNECT_WEBHOOK_SECRET ?? "";
const INTEGRATION_ID = process.env.CONNECT_INTEGRATION_ID ?? "";
if (!KEY || !SECRET || !INTEGRATION_ID) { console.error("faltan credenciales de prueba"); process.exit(1); }
const body = JSON.stringify({ event: "propiedad.actualizada", data: { id: "cat_test" } });
const ts = String(Math.floor(Date.now() / 1000));
const signature = "sha256=" + createHmac("sha256", SECRET).update(`${ts}.${body}`).digest("hex");
const headers = {
  "content-type": "application/json",
  "x-api-key": KEY,
  "x-lumark-timestamp": ts,
  "x-lumark-signature": signature,
  "x-lumark-event": "propiedad.actualizada",
  "x-lumark-delivery": `e2e-${Date.now()}`,
};
const first = await fetch(`${BASE}/api/connect/v1/webhooks/${INTEGRATION_ID}`, { method: "POST", headers, body });
console.log("primer envio:", first.status, await first.text());
const bad = await fetch(`${BASE}/api/connect/v1/webhooks/${INTEGRATION_ID}`, { method: "POST", headers: { ...headers, "x-lumark-signature": "sha256=bad" }, body });
console.log("firma invalida:", bad.status);

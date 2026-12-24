/**
 * E2E de entrar y contestar: un cliente escribe por WhatsApp, el asesor inicia
 * sesión con su contraseña, ve el mensaje en la Bandeja y le responde. Incluye
 * el camino infeliz (contraseña mala, aviso repetido, WhatsApp caído).
 *
 * Trae su propio Graph de mentira en vez de usar `/api/dev/*`, así que corre
 * contra el build de producción (`next start`), donde esas rutas son 404. La
 * app debe arrancar con META_GRAPH_BASE_URL=http://127.0.0.1:4010,
 * ALLOW_SIGNUP=true y META_WEBHOOK_VERIFY_TOKEN. SHOTS=<carpeta> guarda capturas.
 */
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const VERIFY = process.env.META_WEBHOOK_VERIFY_TOKEN;
const GRAPH_PORT = Number(process.env.E2E_GRAPH_PORT ?? 4010);
const SHOTS = process.env.SHOTS;
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-bandeja solo puede ejecutarse contra localhost");
}
if (!VERIFY) throw new Error("Falta META_WEBHOOK_VERIFY_TOKEN");

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
async function until(predicate, timeout = 15_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

const run = Date.now().toString(36);
const digits = String(Date.now()).slice(-7);
const EMAIL = `bandeja-${run}@e2e.test`;
const PASSWORD = "password-e2e-123";
const PHONE_ID = `PN-BANDEJA-${run}`;
const CONTACT = `Cliente Bandeja ${run}`;
const QUESTION = `¿Sigue disponible la casa? ${run}`;
const ANSWER = `Sí, ¿cuándo la quiere ver? ${run}`;

// Graph de mentira: valida la conexión y anota lo que el CRM manda.
const sent = [];
let graphDown = false;
const graph = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const reply = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (graphDown) return reply(500, { error: { message: "caído", type: "OAuthException", code: 1 } });
    if (req.method === "POST" && req.url.endsWith("/messages")) {
      const body = JSON.parse(raw || "{}");
      if (body.status === "read") return reply(200, { success: true });
      sent.push(body);
      return reply(200, { messages: [{ id: `wamid.out.${run}.${sent.length}` }] });
    }
    return reply(200, { success: true, id: PHONE_ID, display_phone_number: "+52 55 0000 0000", verified_name: "Pruebas", name: "Pruebas" });
  });
});
await new Promise((resolve, reject) => graph.once("error", reject).listen(GRAPH_PORT, "127.0.0.1", resolve));

function deliver(waMessageId, text) {
  const raw = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{
      id: `WABA-${run}`,
      changes: [{
        field: "messages",
        value: {
          messaging_product: "whatsapp",
          metadata: { display_phone_number: "5550000000", phone_number_id: PHONE_ID },
          contacts: [{ profile: { name: CONTACT }, wa_id: `521462${digits}` }],
          messages: [{ from: `521462${digits}`, id: waMessageId, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }],
        },
      }],
    }],
  });
  const secret = process.env.META_APP_SECRET;
  return fetch(`${BASE}/api/webhooks/wa/${VERIFY}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(secret ? { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` } : {}),
    },
    body: raw,
  });
}

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
try {
  const owner = await browser.newContext();
  const api = async (path, method = "GET", data) => {
    const res = await owner.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const signup = await api("/api/auth/sign-up/email", "POST", { email: EMAIL, password: PASSWORD, name: "Asesora E2E" });
  check("la cuenta se crea", signup.status < 400, signup);
  const business = await api("/api/auth/organization", "POST", { name: `Bandeja ${run}` });
  check("el negocio se crea", business.status < 400, business);
  const connected = await api("/api/settings/whatsapp", "PUT", { wabaId: `WABA-${run}`, phoneNumberId: PHONE_ID, token: `tok-${run}` });
  check("WhatsApp queda conectado", connected.status === 200, connected);

  const wamid = `wamid.in.${run}`;
  const first = await deliver(wamid, QUESTION);
  check("el aviso de WhatsApp se acepta", first.ok, first.status);

  // Sesión nueva: se entra por la pantalla, no con la cookie del registro.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: BASE, locale: "es-MX", deviceScaleFactor: SHOTS ? 2 : 1 });
  context.setDefaultTimeout(15_000);
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/inbox");
  await page.waitForURL(/\/login/);
  check("sin sesión, la Bandeja manda a iniciar sesión", true);
  await page.fill("#email", EMAIL);
  await page.fill("#password", "contraseña-equivocada");
  const rejected = page.waitForResponse((res) => res.url().includes("/api/auth/sign-in"));
  await page.click("button[type=submit]");
  check("una contraseña equivocada no entra", (await rejected).status() === 401 && page.url().includes("/login"), page.url());
  await page.fill("#password", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  check("con la contraseña correcta entra", true);

  await page.goto("/inbox");
  await page.getByText(CONTACT).first().click();
  await page.getByText(QUESTION).last().waitFor();
  check("el mensaje del cliente se ve en la Bandeja", true);

  const conversations = (await api("/api/conversations")).json?.conversations ?? [];
  const id = conversations.find((item) => item.contact?.name === CONTACT)?.id;
  const texts = async () => ((await api(`/api/conversations/${id}/messages`)).json?.messages ?? []).map((message) => message.text);
  await deliver(wamid, QUESTION);
  await deliver(`${wamid}.2`, `Segundo mensaje ${run}`);
  check("el siguiente mensaje también entra", await until(async () => (await texts()).includes(`Segundo mensaje ${run}`)), await texts());
  check("un aviso repetido no duplica el mensaje", (await texts()).filter((text) => text === QUESTION).length === 1, await texts());

  const composer = page.getByPlaceholder("Escribe una respuesta…");
  await composer.fill(ANSWER);
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  check("la respuesta llega a WhatsApp", await until(async () => sent.some((body) => body.text?.body === ANSWER)), sent);
  check("se manda una sola vez", sent.filter((body) => body.text?.body === ANSWER).length === 1, sent);
  check("la respuesta queda en la conversación", await until(async () => (await texts()).includes(ANSWER)), await texts());
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bandeja.png` });

  graphDown = true;
  const failed = await api(`/api/conversations/${id}/messages`, "POST", { text: `No sale ${run}` });
  check("con WhatsApp caído no dice que se envió", failed.status >= 400 || failed.json?.message?.status === "failed", failed);
  check("la Bandeja sigue respondiendo", (await api("/api/conversations")).status === 200);
  check("sin errores en la pantalla", pageErrors.length === 0, pageErrors);
} catch (error) {
  check("el recorrido termina", false, error instanceof Error ? error.message : error);
} finally {
  await browser.close();
  graph.close();
  graph.closeAllConnections();
}
console.log(failures ? `\n${failures} fallo(s)` : "\nTodo bien");
process.exit(failures ? 1 : 0);

/**
 * E2E del IVA y de los mensajes de cotización de la IA, por Instagram (que no
 * admite archivos): el cliente recibe un solo mensaje corto, el detalle solo si lo
 * pide, y el IVA sigue lo de Ajustes › Cotizaciones salvo que en esa cotización se
 * diga otra cosa.
 *
 * La app debe arrancar con ZERNIO_BASE_URL=http://127.0.0.1:4011/zernio,
 * OPENROUTER_BASE_URL=http://127.0.0.1:4011/llm y ALLOW_SIGNUP=true.
 */
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const VERIFY = process.env.META_WEBHOOK_VERIFY_TOKEN;
const SHOTS = process.env.SHOTS;
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-cotizaciones-ia solo puede ejecutarse contra localhost");
if (!VERIFY) throw new Error("Falta META_WEBHOOK_VERIFY_TOKEN");

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 700)}`}`);
  if (!ok) failures += 1;
}
const run = Date.now().toString(36);
const SECRET = `secreto-${run}`;
const ACCOUNT = `ig-${run}`;
const sent = [];
const prompts = [];
let next = [];
const fake = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const reply = (body) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  if (req.url.startsWith("/llm")) {
    if (req.method === "GET") return reply({ data: [] });
    prompts.push(JSON.stringify(JSON.parse(raw).messages));
    return reply({ choices: [{ message: { role: "assistant", content: JSON.stringify(next.shift() ?? { action: "reply", text: "ok" }) } }] });
  }
  if (req.method === "POST" && /\/inbox\/conversations\/[^/]+\/messages$/.test(req.url)) {
    sent.push(JSON.parse(raw));
    return reply({ message: { id: `z-${run}-${sent.length}` }, data: { messageId: `z-${run}-${sent.length}` } });
  }
  return reply({ data: [], hasMore: false });
});
await new Promise((resolve, reject) => fake.once("error", reject).listen(4011, "127.0.0.1", resolve));

let turn = 0;
/** El cliente escribe, la IA decide `action`, y vuelve todo lo que se le mandó. */
async function say(text, action) {
  next = [action];
  const before = sent.length;
  turn += 1;
  const raw = JSON.stringify({ id: `evt-${run}-${turn}`, event: "message.received", account: { id: ACCOUNT, platform: "instagram" }, message: {
    id: `in-${run}-${turn}`, platformMessageId: `mid.${run}.${turn}`, conversationId: `hilo-${run}`, direction: "incoming", text,
    sentAt: new Date().toISOString(), sender: { id: `cliente-${run}`, name: `Cliente ${run}` }, attachments: [],
  } });
  await fetch(`${BASE}/api/webhooks/ig/${VERIFY}`, { method: "POST", body: raw, headers: { "content-type": "application/json", "x-zernio-signature": createHmac("sha256", SECRET).update(raw).digest("hex") } });
  const end = Date.now() + 25_000;
  while (Date.now() < end && sent.length === before) await new Promise((resolve) => setTimeout(resolve, 200));
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  return sent.slice(before).map((body) => body.message ?? body.text ?? JSON.stringify(body));
}

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX", deviceScaleFactor: SHOTS ? 2 : 1 });
const api = async (path, method = "GET", data) => {
  const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
  return { status: res.status(), json: await res.json().catch(() => null) };
};
const must = (label, res) => { if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`); return res.json; };
const quotes = async () => must("cotizaciones", await api("/api/quotes")).quotes;

try {
  const signup = () => api("/api/auth/sign-up/email", "POST", { email: `cot-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" });
  let account = await signup();
  if (account.status === 429) { await new Promise((resolve) => setTimeout(resolve, 11_000)); account = await signup(); }
  must("cuenta", account);
  must("negocio", await api("/api/auth/organization", "POST", { name: `Galletas ${run}` }));
  must("IA", await api("/api/settings/ai", "PUT", { token: `sk-${run}` }));
  must("agente", await api("/api/agent/profile", "PUT", { enabled: true, activeInNewConversations: true, maxResponseWaitSeconds: 0 }));
  must("Instagram", await api("/api/settings/instagram", "PUT", { source: "zernio", accountRef: ACCOUNT, token: `llave-${run}`, webhookSecret: SECRET }));
  const product = async (name) => must(name, await api("/api/catalog", "POST", { name, tipo: "producto", price: 6_000 })).product.id;
  const osito = await product("Galleta Osito");
  const gatito = await product("Galleta Gatito");

  const first = await say("Quiero 30 galletas de osito", { action: "create_quote", item_id: osito, quantity: 30, reply: "¡Claro!" });
  check("el cliente recibe un solo mensaje, corto y con el total", first.length === 1 && first[0] === "¡Claro!\n\nTu cotización COT-0001 es por $2,088.00 MXN, IVA incluido. Si quieres ver el detalle, dímelo y te lo mando.", first);
  check("la cotización queda como enviada", (await quotes())[0].status === "sent", await quotes());

  const both = await say("También quiero 20 de gatito", { action: "create_quote", items: [{ item_id: osito, quantity: 30 }, { item_id: gatito, quantity: 20 }], reply: "¡Listo!" });
  check("la IA sabe qué llevaba la anterior para sumarle", prompts.at(-1).includes("ÚLTIMA COTIZACIÓN") && prompts.at(-1).includes("30 Galleta Osito"));
  check("la segunda también es un solo mensaje", both.length === 1 && both[0].includes("$3,480.00 MXN, IVA incluido"), both);
  const detail = await say("¿Qué me estás cobrando?", { action: "quote_details", reply: "Con gusto:" });
  check("si pide aclaración, recibe el detalle de la última", detail.length === 1 && detail[0].includes("30 Galleta Osito: $1,800.00") && detail[0].includes("20 Galleta Gatito: $1,200.00") && detail[0].includes("IVA: $480.00") && detail[0].includes("Total: $3,480.00 MXN"), detail);
  check("sin renglones en cero", !detail[0].includes("Descuento"), detail);

  const noTax = await say("Sin IVA por favor", { action: "create_quote", item_id: osito, quantity: 10, iva: false });
  check("la IA lo apaga en esa cotización", noTax[0]?.includes("$600.00 MXN, sin IVA"), noTax);
  check("sin cambiar lo que dice Ajustes", must("ajustes", await api("/api/settings/business")).settings.chargeTax === true);

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${BASE}/settings/cotizaciones`);
  const toggle = page.getByRole("switch", { name: "Cobrar IVA" });
  check("Ajustes › Cotizaciones abre con el IVA prendido", (await toggle.getAttribute("aria-checked")) === "true");
  await toggle.click();
  await page.getByText("Guardado.").waitFor();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/iva-ajustes.png` });
  await page.reload();
  check("queda apagado al volver", (await toggle.getAttribute("aria-checked")) === "false");
  check("cabe en el celular", (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  must("datos de empresa", await api("/api/settings/business", "PUT", { companyName: "Galletas" }));
  check("guardar los datos de la empresa no lo prende", must("ajustes", await api("/api/settings/business")).settings.chargeTax === false);

  const off = await say("Otras 10 de osito", { action: "create_quote", item_id: osito, quantity: 10 });
  check("apagado: la IA cotiza sin IVA y no lo menciona", off[0]?.includes("es por $600.00 MXN. "), off);
  check("la IA sabe que el negocio no lo cobra", prompts.at(-1).includes("van SIN IVA"));
  const plain = await say("Dame el detalle", { action: "quote_details" });
  check("el detalle tampoco enseña IVA ni subtotal", !/IVA|Subtotal/.test(plain[0]) && plain[0].includes("Total: $600.00 MXN"), plain);
  const invoice = await say("Necesito factura", { action: "create_quote", item_id: osito, quantity: 10, iva: true });
  check("con factura, la IA lo prende en esa cotización", invoice[0]?.includes("$696.00 MXN, IVA incluido"), invoice);

  await page.goto(`${BASE}/quotes`);
  await page.getByRole("button", { name: "Crear cotización" }).first().click();
  const box = page.getByRole("checkbox", { name: "Cobrar IVA" });
  await box.waitFor();
  check("la cotización a mano empieza como dice Ajustes", !(await box.isChecked()));
  await box.check();
  check("y ahí mismo se prende", (await page.getByLabel("IVA (%)").inputValue()) === "16");
  await box.scrollIntoViewIfNeeded();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/iva-cotizacion.png` });
  const [latest] = await quotes();
  const manual = must("a mano", await api("/api/quotes", "POST", { items: [{ name: "Servicio", quantity: 1, unitPrice: 10_000 }] }));
  check("las hechas a mano o por conexión también lo siguen", (await quotes()).find((quote) => quote.id === manual.quoteId)?.total === 10_000 && latest.total === 69_600, await quotes());
  const pdf = await context.request.get(`${BASE}/api/quotes/${manual.quoteId}/pdf`);
  check("el PDF sale", pdf.status() === 200 && (await pdf.body()).subarray(0, 4).toString() === "%PDF");
  check("sin errores en pantalla", errors.length === 0, errors);
} catch (error) {
  check("el recorrido termina", false, error.stack ?? String(error));
} finally {
  await browser.close();
  fake.close();
}
console.log(failures ? `\n${failures} fallaron` : "\nTodo verde");
process.exit(failures ? 1 : 0);

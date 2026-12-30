/**
 * E2E del servidor MCP con el cliente oficial, como lo haría cualquier asistente:
 * token personal, conexión OAuth con pantalla de permiso, lectura, cambios,
 * envío una sola vez, ventana de WhatsApp cerrada y datos de otro negocio.
 *
 * Trae su propio Graph de mentira. La app debe arrancar con
 * META_GRAPH_BASE_URL=http://127.0.0.1:4010, ALLOW_SIGNUP=true,
 * MCP_WRITE_ENABLED=true, MCP_SEND_ENABLED=true y MCP_DCR_ENABLED=true.
 * Con MCP_OFF=1 (y la app con MCP_ENABLED=false) solo comprueba que no exista.
 */
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const VERIFY = process.env.META_WEBHOOK_VERIFY_TOKEN;
const SHOTS = process.env.SHOTS;
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-mcp solo puede ejecutarse contra localhost");
if (!VERIFY) throw new Error("Falta META_WEBHOOK_VERIFY_TOKEN");

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
}
async function until(predicate, timeout = 15_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return null;
}

const run = Date.now().toString(36);
const digits = String(Date.now()).slice(-7);
const PASSWORD = "password-e2e-123";
const PHONE_ID = `PN-MCP-${run}`;
const SECRET_TEXT = `Texto privado ${run}`;

const sent = [];
let graphDown = false;
const graph = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const reply = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.url.includes("/message_templates")) {
      return reply(200, { data: [{ id: "1", name: "seguimiento", language: "es_MX", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Hola {{1}}, ¿seguimos?" }] }] });
    }
    if (req.method === "POST" && req.url.endsWith("/messages")) {
      const body = JSON.parse(raw || "{}");
      if (body.status === "read") return reply(200, { success: true });
      if (graphDown) return reply(500, { error: { message: "caído", type: "OAuthException", code: 1 } });
      sent.push(body);
      return reply(200, { messages: [{ id: `wamid.mcp.${run}.${sent.length}` }] });
    }
    return reply(200, { success: true, id: PHONE_ID, display_phone_number: "+52 55 0000 0000", verified_name: "Pruebas", name: "Pruebas" });
  });
});
await new Promise((resolve, reject) => graph.once("error", reject).listen(4010, "127.0.0.1", resolve));

function deliver(id, text, name, from, at = Date.now()) {
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: `WABA-${run}`, changes: [{ field: "messages", value: {
    messaging_product: "whatsapp", metadata: { display_phone_number: "5550000000", phone_number_id: PHONE_ID },
    contacts: [{ profile: { name }, wa_id: from }],
    messages: [{ from, id, timestamp: String(Math.floor(at / 1000)), type: "text", text: { body: text } }],
  } }] }] });
  const secret = process.env.META_APP_SECRET;
  return fetch(`${BASE}/api/webhooks/wa/${VERIFY}`, { method: "POST", body: raw, headers: {
    "content-type": "application/json",
    ...(secret ? { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}` } : {}),
  } });
}

const rpc = (token, body, headers = {}) => fetch(`${BASE}/mcp`, {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
const callBody = (name, args = {}) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const clients = [];
async function connect(token, options = {}) {
  const client = new Client({ name: "e2e", version: "1.0.0" }, options);
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  clients.push(client);
  return client;
}
const use = (client) => async (name, args = {}) => {
  const result = await client.callTool({ name, arguments: args });
  return { error: result.isError ? result.content[0].text : null, data: result.structuredContent, text: result.content?.[0]?.text };
};
async function account(name) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX", deviceScaleFactor: SHOTS ? 2 : 1 });
  const api = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const auth = await api("/api/auth/sign-up/email", "POST", { email: `${name}-${run}@e2e.test`, password: PASSWORD, name });
  if (auth.status >= 400) throw new Error(`Sin cuenta: ${JSON.stringify(auth)}`);
  await api("/api/auth/organization", "POST", { name: `${name} ${run}` });
  return { context, api };
}

try {
  const owner = await account("Duena");
  if (process.env.MCP_OFF) {
    check("apagado: /mcp no existe", (await rpc(null, {})).status === 404);
    check("apagado: no publica nada de OAuth", (await fetch(`${BASE}/.well-known/oauth-protected-resource/mcp`)).status === 404
      && (await fetch(`${BASE}/.well-known/oauth-authorization-server/oauth`)).status === 404);
    check("apagado: no se crean tokens", (await owner.api("/api/account/asistentes")).status === 404);
    const page = await owner.context.newPage();
    await page.goto(`${BASE}/settings/cuenta`);
    await page.getByText("Cambiar contraseña").first().waitFor();
    check("apagado: «Mi cuenta» no lo menciona", (await page.locator("[data-assistant-access]").count()) === 0);
    check("apagado: la Bandeja abre", (await owner.api("/api/conversations?limit=5&channels=whatsapp")).status === 200);
  } else {
    const wa = await owner.api("/api/settings/whatsapp", "PUT", { wabaId: `WABA-${run}`, phoneNumberId: PHONE_ID, token: `tok-${run}` });
    check("WhatsApp de prueba conectado", wa.status === 200, wa);
    await deliver(`in.1.${run}`, "¿Sigue disponible la casa?", "Ana Abierta", `521462${digits}`);
    await deliver(`in.2.${run}`, "Gracias", "Beto Cerrado", `521463${digits}`, Date.now() - 48 * 3_600_000);

    console.log("Sin permiso no hay nada");
    const naked = await rpc(null, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    check("sin token: 401 y dice dónde conectarse", naked.status === 401 && naked.headers.get("www-authenticate")?.includes("/.well-known/oauth-protected-resource"), naked.headers.get("www-authenticate"));
    check("token inventado: 401", (await rpc("arveo_mcp_inventado", {})).status === 401 && (await rpc("inventado", {})).status === 401);
    check("token en la dirección no sirve", (await fetch(`${BASE}/mcp?access_token=x`, { method: "POST" })).status === 401);
    const healthy = await fetch(`${BASE}/api/health`);
    check("la revisión de salud contesta sin datos", healthy.status === 200 && !JSON.stringify(await healthy.json()).includes("mcp_"));

    console.log("Token personal en «Mi cuenta»");
    const page = await owner.context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto(`${BASE}/settings/cuenta`);
    const card = page.locator("[data-assistant-access]");
    await card.getByText(`${BASE}/mcp`).waitFor();
    await card.getByText("Mi asistente me pide un token").click();
    await card.getByLabel("Nombre del token").fill("Solo lectura");
    check("enviar no viene marcado", !(await card.getByLabel("Enviar mensajes reales a clientes").isChecked()) && !(await card.getByLabel(/Crear y cambiar/).isChecked()));
    await card.getByRole("button", { name: "Crear token" }).click();
    const reader = (await card.getByRole("status").locator("code").innerText()).trim();
    check("el token se muestra una vez", /^arveo_mcp_[\w-]{40,}$/.test(reader));
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/mcp-cuenta.png` });
    await page.reload();
    await card.getByText("Solo lectura").waitFor();
    check("al volver ya no se ve completo", !(await card.innerText()).includes(reader));
    const width = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check("cabe en el celular", width <= 0, width);

    const read = use(await connect(reader));
    const tools = (await clients.at(-1).listTools()).tools;
    check("cliente anterior (2025): ve solo lectura", tools.some((tool) => tool.name === "crm_list_conversations") && tools.every((tool) => tool.annotations?.readOnlyHint), tools.map((tool) => tool.name));
    const modern = await connect(reader, { versionNegotiation: { mode: "auto" } });
    check("cliente nuevo: usa la revisión 2026-07-28", modern.getNegotiatedProtocolVersion?.() === "2026-07-28" && (await modern.listTools()).tools.length === tools.length, modern.getNegotiatedProtocolVersion?.());

    const me = await read("crm_get_current_user");
    check("crm_get_current_user", me.data?.user.role === "owner" && me.data.permissions.join() === "crm:read", me);
    const chats = await until(async () => { const found = await read("crm_list_conversations"); return found.data?.conversations.length === 2 ? found.data : null; });
    check("crm_list_conversations", Boolean(chats), chats);
    const ana = chats.conversations.find((row) => row.contact.name === "Ana Abierta");
    const beto = chats.conversations.find((row) => row.contact.name === "Beto Cerrado");
    check("dice si la ventana está abierta", ana.reply_window.open === true && beto.reply_window.open === false && ana.waiting_for_reply, [ana, beto]);
    const first = await read("crm_list_conversations", { limit: 1 });
    const second = await read("crm_list_conversations", { limit: 1, cursor: first.data.next_cursor });
    check("pagina con cursor sin repetir", first.data.conversations[0].id !== second.data.conversations[0].id && second.data.next_cursor === null, [first, second]);
    check("cursor inventado: error claro", /cursor/i.test((await read("crm_list_conversations", { cursor: "xx" })).error ?? ""));
    check("filtra por texto y por fecha", (await read("crm_list_conversations", { search: "Beto" })).data.conversations.length === 1
      && (await read("crm_list_conversations", { updated_after: new Date(Date.now() - 3_600_000).toISOString() })).data.conversations.every((row) => row.id === ana.id));
    const messages = await read("crm_list_messages", { conversation_id: ana.id });
    check("crm_list_messages", messages.data?.messages[0].text === "¿Sigue disponible la casa?" && messages.data.messages[0].direction === "incoming", messages);
    check("crm_get_conversation y crm_get_contact", (await read("crm_get_conversation", { conversation_id: ana.id })).data?.conversation.id === ana.id
      && (await read("crm_get_contact", { contact_id: ana.contact.id })).data?.recent_conversations.length === 1);
    check("busca por teléfono", (await read("crm_search_contacts", { query: digits })).data.contacts.length === 2);
    for (const name of ["crm_list_deals", "crm_list_tasks", "crm_list_members", "list_catalog", "list_quotes", "get_commercial_metrics"]) {
      const result = await read(name);
      check(name, !result.error && result.data, result);
    }

    console.log("Lectura no puede cambiar ni enviar");
    for (const [name, args] of [["crm_send_message", { conversation_id: ana.id, text: "x", idempotency_key: "prohibido-1" }], ["crm_create_contact", { name: "X", phone: "526640000000" }]]) {
      const denied = await rpc(reader, callBody(name, args));
      check(`${name}: 403 insufficient_scope`, denied.status === 403 && denied.headers.get("www-authenticate")?.includes("insufficient_scope"), denied.status);
    }
    check("las herramientas anteriores tampoco se abren", (await read("send_message", { conversationId: ana.id, text: "x" }).catch((error) => ({ error: error.message }))).error);
    check("no salió ningún mensaje", sent.length === 0, sent);

    console.log("Conexión OAuth de un asistente cualquiera");
    let resolveCode;
    const callback = createServer((req, res) => { resolveCode(new URL(req.url, "http://localhost").searchParams); res.end("Listo"); });
    await new Promise((resolve) => callback.listen(0, "127.0.0.1", resolve));
    const redirectUrl = `http://127.0.0.1:${callback.address().port}/callback`;
    const store = {};
    const authorize = async (allow) => {
      const code = new Promise((resolve) => { resolveCode = resolve; });
      const consent = await owner.context.newPage();
      await consent.goto(store.url.href);
      await consent.getByRole("button", { name: "Permitir" }).waitFor();
      if (allow === "revisar") {
        check("la pantalla no trae marcado enviar", !(await consent.getByLabel("Enviar mensajes reales a tus clientes").isChecked()) && (await consent.getByLabel(/^Ver contactos/).isChecked()));
        if (SHOTS) await consent.screenshot({ path: `${SHOTS}/mcp-permiso.png` });
        await consent.getByRole("button", { name: "Cancelar" }).click();
      } else {
        await consent.getByLabel("Enviar mensajes reales a tus clientes").check();
        await consent.getByRole("button", { name: "Permitir" }).click();
      }
      const params = await code;
      await consent.close();
      return params;
    };
    const provider = {
      redirectUrl,
      clientMetadata: { client_name: "Asistente E2E", redirect_uris: [redirectUrl], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" },
      state: () => "estado-e2e",
      clientInformation: () => store.client, saveClientInformation: (value) => { store.client = value; },
      tokens: () => store.tokens, saveTokens: (value) => { store.tokens = value; },
      codeVerifier: () => store.verifier, saveCodeVerifier: (value) => { store.verifier = value; },
      redirectToAuthorization: (url) => { store.url = url; },
    };
    const transport = () => new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { authProvider: provider });
    const start = async () => { const waiting = transport(); await new Client({ name: "e2e-oauth", version: "1" }).connect(waiting).catch(() => undefined); return waiting; };
    await start();
    check("descubre dónde pedir permiso, con PKCE y el recurso", store.url?.searchParams.get("code_challenge_method") === "S256" && store.url.searchParams.get("resource") === `${BASE}/mcp`, store.url?.href);
    const refused = await authorize("revisar");
    check("cancelar no da acceso", refused.get("error") === "access_denied" && !refused.get("code") && refused.get("state") === "estado-e2e", refused.toString());
    const pending = await start();
    const granted = await authorize("permitir");
    await pending.finishAuth(granted.get("code"));
    check("entrega acceso y renovación", Boolean(store.tokens?.access_token && store.tokens.refresh_token), Object.keys(store.tokens ?? {}));
    const oauthClient = new Client({ name: "e2e-oauth", version: "1" });
    await oauthClient.connect(transport());
    clients.push(oauthClient);
    const act = use(oauthClient);
    check("la conexión tiene los tres permisos", (await act("crm_get_current_user")).data?.permissions.length === 3);
    const token = (fields) => fetch(`${BASE}/oauth/token`, { method: "POST", body: new URLSearchParams({ client_id: store.client.client_id, ...fields }) });
    check("el código sirve una sola vez", (await token({ grant_type: "authorization_code", code: granted.get("code"), redirect_uri: redirectUrl, code_verifier: store.verifier })).status === 400);
    check("no se registra una dirección cualquiera", (await fetch(`${BASE}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["https://evil.example.com/cb"] }) })).status === 400);

    console.log("Cambios");
    const created = await act("crm_create_contact", { name: "Carla Nueva", phone: `+52 664 ${digits}`, email: `carla-${run}@e2e.test`, notes: "Vista por asistente" });
    check("crea el contacto", created.data?.already_existed === false && created.data.contact.email === `carla-${run}@e2e.test`, created);
    const again = await act("crm_create_contact", { name: "Otra", phone: `52664${digits}` });
    const byMail = await act("crm_create_contact", { name: "Otra", email: `CARLA-${run}@e2e.test` });
    check("repetir teléfono o correo devuelve el que ya estaba", [again, byMail].every((result) => result.data?.already_existed && result.data.contact.id === created.data.contact.id && result.data.contact.name === "Carla Nueva"), [again, byMail]);
    check("sin teléfono ni correo no se crea", /teléfono o un correo/.test((await act("crm_create_contact", { name: "Nadie" })).error ?? ""));
    const renamed = await act("crm_update_contact", { contact_id: created.data.contact.id, name: "Carla Pérez" });
    check("cambia solo lo enviado", renamed.data?.contact.name === "Carla Pérez" && renamed.data.contact.email === created.data.contact.email && renamed.data.contact.phone === created.data.contact.phone, renamed);
    const deals = await act("crm_list_deals");
    check("la oportunidad aparece", deals.data.deals.some((deal) => deal.contact.id === created.data.contact.id), deals);
    const board = await owner.api("/api/pipeline/board");
    const stages = (board.json?.stages ?? []).filter((stage) => stage.kind !== "lost" && stage.kind !== "won").map((stage) => stage.name);
    await deliver(`in.3.${run}`, "Hola", "Carla", `521664${digits}`);
    const carla = await until(async () => (await act("crm_list_conversations", { search: "Carla" })).data?.conversations[0]);
    const moved = await act("crm_update_conversation", { conversation_id: carla.id, stage: stages[1], assigned_to: "me", handled_by: "human", mark_read: true });
    check("mueve de etapa, asigna, pasa a persona y marca leída", moved.data?.conversation.stage === stages[1] && moved.data.conversation.assigned_to?.id === me.data.user.id && moved.data.conversation.handled_by === "human" && moved.data.conversation.unread_count === 0, moved);
    const badStage = await act("crm_update_conversation", { conversation_id: carla.id, stage: "No existe", assigned_to: null });
    check("etapa inexistente: no cambia nada", /no existe/.test(badStage.error ?? "") && (await act("crm_get_conversation", { conversation_id: carla.id })).data.conversation.assigned_to?.id === me.data.user.id, badStage);
    check("sin oportunidad abierta no hay etapa que mover", /oportunidad abierta/.test((await act("crm_update_conversation", { conversation_id: ana.id, stage: stages[1] })).error ?? ""));
    check("asignar a un extraño se rechaza", /no es de este equipo/.test((await act("crm_update_conversation", { conversation_id: ana.id, assigned_to: "usr_ajeno" })).error ?? ""));
    check("nota interna", Boolean((await act("crm_add_note", { conversation_id: ana.id, body: SECRET_TEXT })).data?.note_id) && sent.length === 0);
    const task = await act("crm_create_task", { title: "Llamar a Ana", contact_id: ana.contact.id, due_at: "2027-01-15T10:00:00-08:00" });
    check("tarea con fecha y responsable", (await act("crm_list_tasks")).data.tasks.some((row) => row.id === task.data?.task_id && row.due_at === "2027-01-15T18:00:00.000Z" && row.assigned_to?.id === me.data.user.id), task);

    console.log("Envíos");
    const message = { conversation_id: ana.id, text: `Sí, sigue disponible. ${SECRET_TEXT}`, idempotency_key: `envio-${run}-1` };
    const [one, two] = await Promise.all([act("crm_send_message", message), act("crm_send_message", message)]);
    const three = await act("crm_send_message", message);
    check("la misma clave manda un solo mensaje, aun a la vez", sent.length === 1 && three.data?.already_sent === true && [one, two].some((result) => result.data?.message_id === three.data.message_id), [one, two, three, sent.length]);
    check("la misma clave con otro texto se rechaza", /ya se usó/.test((await act("crm_send_message", { ...message, text: "otro" })).error ?? "") && sent.length === 1);
    const closed = { conversation_id: beto.id, text: "Hola", idempotency_key: `envio-${run}-2` };
    const refusedSend = await act("crm_send_message", closed);
    check("ventana de 24 h cerrada: no manda nada y pide plantilla", /24 horas/.test(refusedSend.error ?? "") && /plantilla aprobada/.test(refusedSend.error) && sent.length === 1, refusedSend);
    const templates = await act("crm_list_message_templates");
    check("lista plantillas", templates.data?.templates[0]?.params_count === 1, templates);
    check("plantilla con datos de menos: no manda", /necesita 1/.test((await act("crm_send_template_message", { conversation_id: beto.id, template_name: "seguimiento", language: "es_MX", idempotency_key: `envio-${run}-3` })).error ?? "") && sent.length === 1);
    const template = { conversation_id: beto.id, template_name: "seguimiento", language: "es_MX", params: ["Beto"], idempotency_key: `envio-${run}-3` };
    await act("crm_send_template_message", template);
    check("la plantilla sí sale, y una vez", (await act("crm_send_template_message", template)).data?.already_sent === true && sent.length === 2 && sent[1].type === "template", sent);
    graphDown = true;
    const lost = { conversation_id: ana.id, text: "¿Te llamo?", idempotency_key: `envio-${run}-4` };
    const unsure = await act("crm_send_message", lost);
    graphDown = false;
    const retry = await act("crm_send_message", lost);
    check("si no se sabe si salió, no se repite solo", /No lo repitas/.test(unsure.error ?? "") && /No lo repitas/.test(retry.error ?? "") && sent.length === 2, [unsure, retry]);
    const thread = await owner.api(`/api/conversations/${ana.id}/messages`);
    check("queda en la conversación como del asistente", thread.json.messages.at(-1).origin === "mcp" && thread.json.messages.at(-1).text === message.text, thread.json.messages.at(-1));
    await page.goto(`${BASE}/inbox?c=${ana.id}`);
    await page.getByText("Ana Abierta").first().click().catch(() => undefined);
    await page.getByText("Asistente", { exact: true }).last().waitFor({ timeout: 10_000 }).then(() => check("la burbuja dice «Asistente»", true), () => check("la burbuja dice «Asistente»", false));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/mcp-chat.png` });
    const manual = await owner.api(`/api/conversations/${ana.id}/messages`, "POST", { text: "A mano" });
    check("enviar a mano sigue igual", manual.status === 200 && sent.length === 3 && sent[2].text.body === "A mano", manual);

    console.log("Otro negocio y un asesor");
    const other = await account("Ajena");
    const foreign = use(await connect((await other.api("/api/account/asistentes", "POST", { name: "Ajeno", scopes: ["crm:read", "crm:write", "crm:send"], expiresInDays: null })).json.token));
    check("otro negocio no ve nada en sus listas", (await foreign("crm_list_conversations")).data.conversations.length === 0 && (await foreign("crm_search_contacts", { query: "Ana" })).data.contacts.length === 0
      && (await foreign("crm_list_tasks")).data.tasks.length === 0 && (await foreign("crm_list_deals")).data.deals.length === 0);
    const attempts = [
      ["crm_get_conversation", { conversation_id: ana.id }], ["crm_list_messages", { conversation_id: ana.id }], ["crm_get_contact", { contact_id: ana.contact.id }],
      ["crm_update_contact", { contact_id: ana.contact.id, name: "Robado" }], ["crm_update_conversation", { conversation_id: ana.id, mark_read: true }],
      ["crm_add_note", { contact_id: ana.contact.id, body: "x" }], ["crm_create_task", { title: "x", contact_id: ana.contact.id }], ["crm_create_task", { title: "x", assigned_to: me.data.user.id }],
      ["crm_send_message", { conversation_id: ana.id, text: "x", idempotency_key: "ajeno-0001" }], ["crm_send_template_message", { ...template, idempotency_key: "ajeno-0002" }],
    ];
    const leaks = [];
    for (const [name, args] of attempts) { const result = await foreign(name, args); if (!result.error || JSON.stringify(result).includes("Ana")) leaks.push([name, result]); }
    check("con los IDs de otro negocio, todo se niega", leaks.length === 0 && sent.length === 3, leaks);
    check("tampoco revoca lo ajeno", (await other.api("/api/account/asistentes", "DELETE", { tokenId: (await owner.api("/api/account/asistentes")).json.tokens[0].id })).status === 404);

    const EMAIL = `asesor-${run}@e2e.test`;
    const invited = await owner.api("/api/settings/team", "POST", { name: "Asesor", email: EMAIL, password: PASSWORD, role: "member" });
    const adviser = await browser.newContext();
    await adviser.request.post(`${BASE}/api/auth/sign-in/email`, { data: { email: EMAIL, password: PASSWORD }, headers: { origin: BASE } });
    const adviserApi = async (method, data) => { const res = await adviser.request.fetch(`${BASE}/api/account/asistentes`, { method, data, headers: { origin: BASE } }); return { status: res.status(), json: await res.json().catch(() => null) }; };
    check("un asesor solo puede dar lectura", (await adviserApi("GET")).json?.scopes?.join() === "crm:read" && (await adviserApi("POST", { name: "Enviar", scopes: ["crm:send"], expiresInDays: 30 })).status === 422, invited);
    const limited = use(await connect((await adviserApi("POST", { name: "Lectura", scopes: ["crm:read"], expiresInDays: 30 })).json.token));
    check("un asesor no ve lo que no es suyo", (await limited("crm_list_conversations")).data.conversations.length === 0 && Boolean((await limited("crm_list_messages", { conversation_id: ana.id })).error)
      && (await limited("crm_search_contacts")).data.contacts.length === 0 && (await limited("crm_list_members")).data.members.length === 1);

    console.log("Límites, bitácora y cierre");
    check("una página ajena no lo puede usar", (await rpc(reader, callBody("crm_get_current_user"), { origin: "https://evil.example.com" })).status === 403);
    check("sin CORS para cualquiera", (await fetch(`${BASE}/mcp`, { method: "OPTIONS", headers: { origin: "https://evil.example.com" } })).status === 403);
    check("cuerpo roto y enorme", (await rpc(reader, "{")).status === 400 && (await rpc(reader, JSON.stringify({ x: "a".repeat(300_000) }))).status === 413);
    const strange = await act("crm_get_contact", { contact_id: "' OR 1=1 --" });
    check("un ID raro da un error limpio", /No existe ese contacto/.test(strange.error ?? ""), strange);
    const oldRefresh = store.tokens.refresh_token;
    const renewed = await (await token({ grant_type: "refresh_token", refresh_token: oldRefresh })).json();
    check("renueva el acceso", Boolean(renewed.access_token) && renewed.refresh_token !== oldRefresh);
    const stolen = await token({ grant_type: "refresh_token", refresh_token: oldRefresh });
    check("una renovación repetida cierra la conexión", stolen.status === 400 && (await rpc(renewed.access_token, callBody("crm_get_current_user"))).status === 401);
    await page.goto(`${BASE}/settings/cuenta`);
    await card.getByText("Solo lectura").waitFor();
    await card.getByRole("button", { name: "Desconectar" }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Desconectar" }).click();
    check("desconectar corta el acceso al momento", Boolean(await until(async () => (await rpc(reader, callBody("crm_get_current_user"))).status === 401)));
    const fast = (await owner.api("/api/account/asistentes", "POST", { name: "Rápido", scopes: ["crm:read"], expiresInDays: 30 })).json.token;
    const statuses = [];
    for (let n = 0; n < 130 && statuses.at(-1) !== 429; n++) statuses.push((await rpc(fast, { jsonrpc: "2.0", id: n, method: "ping" })).status);
    check("demasiadas llamadas: 429", statuses.at(-1) === 429, statuses.length);
    check("sin errores en pantalla", pageErrors.length === 0, pageErrors);
  }
} catch (error) {
  check("el recorrido termina", false, error.stack ?? String(error));
} finally {
  for (const client of clients) await client.close().catch(() => undefined);
  await browser.close();
  graph.close();
}
console.log(failures ? `\n${failures} fallaron` : "\nTodo verde");
process.exit(failures ? 1 : 0);

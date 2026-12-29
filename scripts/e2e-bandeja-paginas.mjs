/**
 * E2E de la Bandeja por páginas con cientos de chats: orden, desplazamiento,
 * búsqueda, filtros, contadores, comentarios agrupados, mensaje nuevo,
 * reconexión, canales ocultos y lo que ve un asesor. La referencia es la lista completa
 * (`/api/conversations` sin `limit`), que otras pantallas siguen usando.
 *
 * Siembra directo en la base: solo corre contra localhost, con DATABASE_URL
 * local y ALLOW_SIGNUP=true. CHATS=<n> cambia el tamaño; SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import postgres from "postgres";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-bandeja-paginas solo puede ejecutarse contra localhost y una base local");
const CHATS = Number(process.env.CHATS ?? 600);
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
}
async function until(predicate, timeout = 20_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const sql = postgres(DB, { max: 2, onnotice: () => undefined });
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});

try {
  const apiOf = (context) => async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    const body = await res.body();
    let json = null;
    try { json = JSON.parse(body.toString()); } catch { /* sin JSON */ }
    if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${body.toString().slice(0, 200)}`);
    return { json, bytes: body.length };
  };
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, viewport: { width: 1440, height: 900 }, locale: "es-MX" });
  const api = apiOf(context);
  await api("/api/auth/sign-up/email", "POST", { email: `duena-${run}@e2e.test`, password: PASSWORD, name: "Dueña" });
  await api("/api/auth/organization", "POST", { name: `Páginas ${run}` });
  await api("/api/settings/team", "POST", { name: "Maria", email: `maria-${run}@e2e.test`, password: PASSWORD, role: "member" });
  const { members } = (await api("/api/members")).json;
  const maria = members.find((member) => member.email === `maria-${run}@e2e.test`).userId;
  const [{ organization_id: org }] = await sql`select organization_id from member where user_id = ${maria}`;

  console.log("== Datos ==");
  const stages = await sql`select id, name from pipeline_stage where organization_id = ${org} and pipeline = 'prospectos' order by position`;
  const names = ["José Ñandú", "Ana López", "Construcciones del Río", "Peña 100%", "Íñigo_Ruiz"];
  const channels = ["whatsapp", "whatsapp", "instagram", "messenger", "comments"];
  const now = Date.now();
  const rows = { contact: [], conversation: [], message: [], lead: [] };
  for (let i = 0; i < CHATS; i += 1) {
    const n = String(i).padStart(4, "0");
    const channel = channels[i % channels.length];
    // De tres en tres comparten fecha exacta: el orden lo decide el id.
    const at = new Date(now - 3_600_000 - Math.floor(i / 3) * 60_000);
    // Comentarios: cada persona tiene dos hilos con la identidad vieja, muy separados.
    const identity = channel === "comments" ? `fbc:post${n}:${run}autor${Math.floor(i / 5) % Math.ceil(CHATS / 10)}` : `${channel}-${run}-${n}`;
    rows.contact.push({ id: `ct_${run}${n}`, organization_id: org, channel, wa_identity: identity, name: `${names[i % 7] ?? "Cliente"} ${n}`, phone: channel === "whatsapp" ? `52664${run.length}${n}77` : null, assigned_user_id: i % 4 === 0 ? maria : null });
    // Uno de cada 50 aún no tiene mensajes: ordena por fecha de creación.
    const empty = i % 50 === 49;
    rows.conversation.push({ id: `cv_${run}${n}`, organization_id: org, contact_id: `ct_${run}${n}`, channel, unread_count: i % 3 === 0 ? 2 : 0, last_message_at: empty ? null : at, created_at: at });
    if (!empty) {
      rows.message.push({ id: `msg_${run}${n}a`, organization_id: org, conversation_id: `cv_${run}${n}`, direction: "in", text: `Pregunta ${n}`, created_at: new Date(at - 1000) });
      rows.message.push({ id: `msg_${run}${n}b`, organization_id: org, conversation_id: `cv_${run}${n}`, direction: i % 2 ? "in" : "out", text: `Último ${n} ${"detalle ".repeat(12)}`, created_at: at });
    }
    if (i % 3 !== 2) rows.lead.push({ id: `ld_${run}${n}`, organization_id: org, contact_id: `ct_${run}${n}`, stage_id: stages[i % stages.length].id });
  }
  for (const [table, list] of Object.entries(rows)) {
    for (let i = 0; i < list.length; i += 500) await sql`insert into ${sql(table)} ${sql(list.slice(i, i + 500))}`;
  }
  // La base actualiza sus estadísticas sola, pero hasta un minuto después: recién cargados
  // cientos de chats, el Dashboard podía pasar de 15 s según en qué momento se abriera.
  await sql`analyze contact, conversation, message, lead`;

  console.log("== El servidor: páginas contra la lista completa ==");
  const CHANNELS = "whatsapp,instagram,messenger,comments";
  const walk = async (call, filters = {}, limit = 37) => {
    const out = [];
    let cursor;
    do {
      const { json } = await call(`/api/conversations?${new URLSearchParams({ channels: CHANNELS, ...filters, limit: String(limit), ...(cursor ? { cursor } : {}) })}`);
      out.push(...json.conversations);
      cursor = json.nextCursor;
    } while (cursor);
    return out;
  };
  const full = (await api("/api/conversations")).json.conversations;
  const plain = (list) => list.map((c) => c.id).sort();
  const all = await walk(api);
  check("hay cientos de chats", full.length > CHATS * 0.8, full.length);
  check("las páginas traen todos, sin repetir ni saltar", same(plain(all), plain(full)) && new Set(all.map((c) => c.id)).size === all.length, [all.length, full.length]);
  check("los comentarios se juntan por persona aunque sus hilos caigan en páginas distintas", all.filter((c) => c.channel === "comments").length < rows.conversation.filter((c) => c.channel === "comments").length);
  const unread = (list) => Object.fromEntries(list.map((c) => [c.id, c.unreadCount]));
  check("cada chat dice los mismos sin leer", same(Object.entries(unread(all)).sort(), Object.entries(unread(full)).sort()));
  check("van del más reciente al más viejo", all.every((c, i) => i === 0 || all[i - 1].sortKey > c.sortKey));
  const clean = (text) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const cases = [
    ["No leídas", { filter: "unread" }, (c) => c.unreadCount > 0],
    ["Esperando respuesta", { filter: "waiting" }, (c) => c.lastMessageDirection === "in"],
    ["un canal", { channel: "messenger" }, (c) => c.channel === "messenger"],
    ["una etapa", { stage: stages[1].name }, (c) => c.stageName === stages[1].name],
    ["un asesor", { advisor: maria }, (c) => c.contact.assignedUserId === maria],
    ["nombre sin acentos", { q: "jose nandu" }, (c) => clean(c.contact.name).includes("jose nandu")],
    ["el signo %", { q: "100%" }, (c) => c.contact.name.includes("100%") || (c.contact.phone ?? "").includes("100")],
    ["el guion bajo", { q: "o_r" }, (c) => clean(c.contact.name).includes("o_r")],
    ["teléfono con espacios", { q: "+52 664" }, (c) => (c.contact.phone ?? "").includes("52664")],
    ["todo junto", { q: "cliente", filter: "unread", channel: "whatsapp", advisor: maria }, (c) => clean(c.contact.name).includes("cliente") && c.unreadCount > 0 && c.channel === "whatsapp" && c.contact.assignedUserId === maria],
  ];
  for (const [name, filters, keep] of cases) {
    const got = plain(await walk(api, filters));
    const expected = plain(full.filter(keep));
    check(`filtro ${name}: abarca todos los chats (${expected.length})`, expected.length > 0 && same(got, expected), [got.length, expected.length]);
  }
  const countsOf = async (call, filters = {}) => (await call(`/api/conversations?${new URLSearchParams({ channels: CHANNELS, limit: "1", counts: "1", ...filters })}`)).json.counts;
  const tally = (list) => Object.fromEntries([...new Set(list.map((c) => c.channel))].sort().map((channel) => {
    const own = list.filter((c) => c.channel === channel);
    return [channel, { all: own.length, unread: own.filter((c) => c.unreadCount > 0).length, waiting: own.filter((c) => c.lastMessageDirection === "in").length }];
  }));
  const counts = await countsOf(api);
  check("los contadores suman toda la Bandeja", counts.total === full.length && same(Object.fromEntries(Object.entries(counts.channels).sort()), tally(full)), counts);

  console.log("== Asesor ==");
  const team = await browser.newContext({ serviceWorkers: "block", baseURL: BASE });
  const mariaApi = apiOf(team);
  await mariaApi("/api/auth/sign-in/email", "POST", { email: `maria-${run}@e2e.test`, password: PASSWORD });
  const own = await walk(mariaApi);
  const ownFull = (await mariaApi("/api/conversations")).json.conversations;
  check("solo recibe sus chats", own.length > 0 && own.every((c) => c.contact.assignedUserId === maria) && same(plain(own), plain(ownFull)), [own.length, ownFull.length]);
  const ownCounts = await countsOf(mariaApi);
  check("sus contadores no revelan los ajenos", ownCounts.total === ownFull.length && same(Object.fromEntries(Object.entries(ownCounts.channels).sort()), tally(ownFull)), ownCounts);
  const foreign = full.find((c) => c.contact.assignedUserId !== maria);
  const probe = async (query) => (await mariaApi(`/api/conversations?${new URLSearchParams({ channels: CHANNELS, ...query })}`)).json.conversations.length;
  check("pedir un chat ajeno por su clave no lo entrega", (await probe({ ids: foreign.id })) === 0 && (await probe({ contact: foreign.contact.id })) === 0);
  check("ni filtrando por otra persona", (await probe({ limit: "50", advisor: members.find((m) => m.userId !== maria).userId })) === 0);
  await team.close();

  console.log("== La pantalla ==");
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const reads = [];
  page.on("request", (req) => { if (req.url().includes("/api/conversations?")) reads.push(new URL(req.url()).searchParams); });
  // El canal en vivo se puede cortar y negar, para probar la reconexión.
  await page.addInitScript(() => {
    const Native = window.EventSource;
    window.__sources = [];
    window.EventSource = class extends Native {
      constructor(...args) { super(...args); window.__sources.push(this); }
    };
  });
  await page.goto("/inbox");
  const list = page.locator("ul:has(> li > button)").first();
  const rowsUi = list.locator("> li");
  await rowsUi.first().waitFor();
  check("abre con una sola página", (await rowsUi.count()) <= 80, await rowsUi.count());
  check("el contador dice el total real", (await page.locator("header:has(> div > h2)").first().innerText()).includes(String(full.length)));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bandeja-paginas.png` });
  const box = list.locator("xpath=..");
  const toEnd = () => box.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  check("al bajar aparecen todos", await until(async () => { await toEnd(); return (await rowsUi.count()) === full.length; }, 60_000), await rowsUi.count());
  const seen = await rowsUi.evaluateAll((items) => items.map((item) => /\b\d{4}\b/.exec(item.innerText)?.[0]));
  check("en el orden del servidor", same(seen, all.map((c) => c.contact.name.slice(-4))), seen.slice(0, 5));

  console.log("== Reconexión ==");
  // Más de lo que cabe en una lectura (200): tras reconectar se debe poder seguir bajando.
  const missed = all.at(-1);
  const drop = () => page.evaluate(() => window.__sources.at(-1).dispatchEvent(new Event("error")));
  const back = () => page.evaluate(() => window.__sources.at(-1).dispatchEvent(new Event("open")));
  await drop();
  await sql`insert into message ${sql({ id: `msg_${run}corte`, organization_id: org, conversation_id: missed.id, direction: "in", text: `Durante el corte ${run}`, created_at: new Date() })}`;
  await sql`update conversation set last_message_at = now() at time zone 'utc', unread_count = unread_count + 1 where id = ${missed.id}`;
  await back();
  check("al volver sube el chat que escribió durante el corte", await until(async () => (await rowsUi.first().innerText()).includes(`Durante el corte ${run}`)), await rowsUi.first().innerText());
  check("y se puede seguir bajando hasta el último", await until(async () => { await toEnd(); return (await rowsUi.count()) === full.length; }, 60_000), await rowsUi.count());

  // Reconectar mientras viaja una página: esa respuesta se descarta y hay que volver a pedirla.
  await page.reload();
  await rowsUi.first().waitFor();
  let held = null;
  await page.route(/\/api\/conversations\?.*cursor=/, (route) => (held ? route.continue() : void (held = route)));
  await toEnd();
  await until(() => held !== null);
  const first = await rowsUi.count();
  await drop();
  const reread = page.waitForResponse((res) => res.url().includes("counts=1"));
  await back();
  await reread;
  await page.waitForTimeout(300);
  await held.continue();
  check("reconectar a media página no deja la lista detenida", await until(async () => (await rowsUi.count()) > first, 5_000), await rowsUi.count());
  await page.unroute(/\/api\/conversations\?.*cursor=/);

  console.log("== Filtros en la pantalla ==");
  const waiting = full.filter((c) => c.lastMessageDirection === "in").length + (missed.lastMessageDirection === "in" ? 0 : 1);
  // Se llega desde el Dashboard; en la Bandeja ya no hay botón.
  await page.goto(`${BASE}/inbox?filter=waiting`);
  check("«Esperando respuesta» llega hasta el último", await until(async () => { await toEnd(); return (await rowsUi.count()) === waiting; }, 60_000), [await rowsUi.count(), waiting]);
  await page.getByRole("button", { name: "Ver todas" }).click();
  const unreadButton = page.getByRole("button", { name: /^No leídas/ });
  await unreadButton.click();
  check("«No leídas» se enciende y se apaga con el mismo botón", (await unreadButton.getAttribute("aria-pressed")) === "true" && await until(async () => (await unreadButton.click(), await unreadButton.getAttribute("aria-pressed")) === "false"));
  check("solo quedan los filtros de asesor y no leídas", (await page.getByLabel("Filtrar por asesor").count()) === 1 && (await page.getByLabel("Filtrar por etapa del embudo").count()) === 0 && (await page.getByRole("button", { name: /^(Todas|Esperando respuesta)/ }).count()) === 0);
  const oldest = all.at(-2).contact.name;
  await page.getByLabel("Buscar conversación").fill(oldest);
  check("buscar encuentra un chat que no se había cargado", await until(async () => (await rowsUi.count()) === 1 && (await rowsUi.first().innerText()).includes(oldest)), await rowsUi.count());
  await page.getByLabel("Buscar conversación").fill("");
  await until(async () => (await rowsUi.count()) >= 40);

  console.log("== Mensaje nuevo ==");
  await page.waitForTimeout(500);
  reads.length = 0;
  const target = all.at(-3);
  await sql`update conversation set last_message_at = now() at time zone 'utc' where id = ${target.id}`;
  await page.evaluate((id) => window.__sources.at(-1).dispatchEvent(new MessageEvent("conversation.updated", { data: JSON.stringify({ conversation: { id } }) })), target.id);
  check("el chat que cambió sube al primer lugar", await until(async () => (await rowsUi.first().innerText()).includes(target.contact.name)), await rowsUi.first().innerText());
  check("y solo se lee ese chat", reads.length > 0 && reads.every((params) => params.get("ids") === target.id), reads.map(String));

  const before = (await api("/api/conversations")).bytes;
  const after = (await api(`/api/conversations?channels=${CHANNELS}&ids=${target.id}&counts=1`)).bytes;
  console.log(`KB por aviso con ${full.length} chats: antes ${((before * 2) / 1024).toFixed(1)} (dos listas completas) · ahora ${(after / 1024).toFixed(1)}`);
  check("un aviso pesa menos de 5 KB", after < 5 * 1024, after);
  console.log("== Canales ocultos: el menú no anuncia lo que la Bandeja no enseña ==");
  const [{ total: byChannel }] = await sql`select jsonb_object_agg(channel, unread) as total from (select channel, sum(unread_count)::int as unread from conversation where organization_id = ${org} group by 1) c`;
  const everything = Object.values(byChannel).reduce((sum, value) => sum + value, 0);
  await sql`insert into email_account (id, organization_id, label, email_address, smtp_host, smtp_port, smtp_user, smtp_pass_cipher, smtp_pass_iv, smtp_pass_tag, imap_host, imap_port, imap_user, imap_pass_cipher, imap_pass_iv, imap_pass_tag)
    values (${`em_${run}`}, ${org}, 'Avisos', 'avisos@e2e.test', 'smtp.e2e.test', 465, 'avisos@e2e.test', 'x', 'x', 'x', 'imap.e2e.test', 993, 'avisos@e2e.test', 'x', 'x', 'x')`;
  await sql`insert into email_message (id, organization_id, account_id, message_id, from_email, "to", subject, body_text, direction)
    values (${`eml_${run}`}, ${org}, ${`em_${run}`}, ${`<${run}@e2e.test>`}, 'alguien@e2e.test', ${sql.json({ value: [] })}, 'Hola', 'Hola', 'inbound')`;
  const saved = (await api("/api/settings/modules")).json.preferences;
  const hide = (hiddenInboxChannels) => api("/api/settings/modules", "PATCH", { ...saved, hiddenInboxChannels });
  const announced = async (call = api) => (await call("/api/conversations/unread")).json.unread + (await call("/api/email/stats")).json.unread;
  const board = async () => (await api("/api/dashboard?period=30d")).json;
  check("con todo visible cuenta todo", (await announced()) === everything + 1 && (await board()).inbox.unreadCount === everything, [await announced(), everything]);
  await hide(["comments", "email"]);
  const shown = (await api("/api/conversations?channels=whatsapp,instagram,messenger&limit=200&filter=unread&counts=1")).json;
  check("al ocultar Comentarios y Correo deja de contarlos", byChannel.comments > 0 && (await announced()) === everything - byChannel.comments, [await announced(), everything, byChannel]);
  const hiddenBoard = await board();
  check("el Dashboard cuenta lo mismo, sin esperar un minuto", hiddenBoard.inbox.unreadCount === everything - byChannel.comments, hiddenBoard.inbox);
  const waitingShown = Object.values(shown.counts.channels).reduce((sum, channel) => sum + channel.waiting, 0);
  check("y «esperando respuesta» coincide con la lista que abre", hiddenBoard.attention.waitingCount === waitingShown, [hiddenBoard.attention.waitingCount, waitingShown]);
  await hide(["whatsapp", "instagram", "messenger", "email"]);
  await page.goto("/dashboard");
  const badge = page.locator('nav a[href="/inbox"]').first();
  check("el número del menú es el de los canales visibles", await until(async () => (await badge.innerText()).includes(byChannel.comments > 99 ? "99+" : String(byChannel.comments))), await badge.innerText());
  await hide(["whatsapp", "instagram", "messenger", "comments", "tiktok", "google_business", "mercado_libre", "webchat", "email"]);
  await page.reload();
  await page.waitForResponse((res) => res.url().includes("/api/conversations/unread"));
  check("sin canales visibles el menú no enseña número", (await announced()) === 0 && await until(async () => !/\d/.test(await badge.innerText())), await badge.innerText());
  await hide([]);
  check("al volver a mostrarlos no se perdió ninguno", (await announced()) === everything + 1, await announced());

  check("sin errores de JavaScript", errors.length === 0, errors);
} catch (error) {
  failures += 1;
  console.error(error);
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} comprobaciones fallaron` : "\nTodo bien");
process.exit(failures ? 1 : 0);

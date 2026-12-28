/**
 * Copia del CRM en el dispositivo (docs/copia-en-el-dispositivo.md).
 *
 * Mientras el servidor responde, no cambia nada: todo sale de la red y aquí solo
 * se guarda una copia. Cuando el servidor se cae o se satura, las pantallas y
 * listas que la persona ya había abierto salen de esa copia.
 *
 * Dos reglas que no se negocian:
 * - Lo que no se guardó nunca responde como si se hubiera guardado.
 * - Lo escrito durante la caída queda en este dispositivo y solo se envía cuando
 *   la persona lo pide: reenviarlo solo podría duplicar un mensaje o un cobro.
 */

const COPIES = "crm-copias-v1";
const ASSETS = "crm-archivos-v1";
const SAVED_AT = "x-copia-guardada";

/** Una copia más vieja que esto ya no se enseña. */
const COPY_MAX_AGE = 12 * 60 * 60 * 1000;
/** Cada cuánto se renueva la copia de una pantalla abierta desde el menú. */
const PAGE_REFRESH = 30 * 60 * 1000;
const PENDING_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const MAX_COPIES = 400;
const MAX_ASSETS = 300;
const MAX_COPY_CHARS = 3_000_000;
const MAX_PENDING_BYTES = 25 * 1024 * 1024;

/** Espera antes de sospechar que el servidor está saturado. */
const SLOW_READ = 4_000;
/** Un guardado puede tardar de verdad (fotos, correo): se le da más margen. */
const SLOW_WRITE = 20_000;
const PROBE_TIMEOUT = 4_000;
const PROBE_REUSE = 3_000;

/** Primer segmento de cada pantalla con sesión. Lo vigila tests/unit/device-cache.test.ts. */
const APP_PAGES = [
  "agent", "automations", "balance", "bookings", "branches", "broadcasts", "catalog", "commercial",
  "contacts", "contratos", "copiloto", "cuenta", "dashboard", "email", "expedientes", "fotos", "hojas",
  "ia-automatizacion", "inbox", "inicio", "inteligencia", "lab", "modulo-insumos", "notificaciones", "ofertas",
  "pipeline", "projects", "prospectos", "publicaciones", "quotes", "recordatorios", "segmentos", "settings", "suppliers", "tareas", "volantes",
];

/** Ni se miran: sesión, conexiones en vivo, y el propio latido. */
const PASS_THROUGH = /^\/api\/(auth|account|events|health|dev|bot|webhooks|webchat|connect|lumark-connect|copilot\/chat)(\/|$)/;

/** Pueden traer claves, tokens o respaldos: jamás se copian al dispositivo. */
const PRIVATE_READ = /^\/api\/(admin|integrations|whatsapp|settings(?!\/(team|business)$))(\/|$)/;

const ID = "[^/]+";
/** Lo que la persona captura. Solo esto queda en «Sin guardar»; nunca claves ni borrados. */
const SAVEABLE = [
  ["Contacto", "contacts"], ["Contacto", `contacts/${ID}`], ["Nota de contacto", `contacts/${ID}/notes`],
  ["Mensaje", `conversations/${ID}/messages`], ["Archivo o nota de voz", `conversations/${ID}/messages/media`],
  ["Correo", "email/messages"],
  ["Cita", "bookings"], ["Cita", `bookings/${ID}`],
  ["Tarea", "tareas"], ["Tarea", `tareas/${ID}`], ["Recordatorio", `recordatorios(/${ID})?`],
  ["Proyecto", "projects"], ["Proyecto", `projects/${ID}`],
  ["Proyecto", `projects/${ID}/(items|quotes|status|transition)`], ["Proyecto", `projects/${ID}/(items|steps)/${ID}`],
  ["Tarea de proyecto", `projects/${ID}/tasks(/${ID}(/step)?)?`],
  ["Plantilla de proyecto", `project-templates(/${ID})?`],
  ["Propiedad o producto", `catalog(/${ID})?`], ["Costos", `catalog/${ID}/costs`], ["Fotos", `catalog/${ID}/images`],
  ["Cotización", `quotes(/${ID}(/status)?)?`], ["Oferta", `ofertas(/${ID}/events)?`],
  ["Oportunidad", `pipeline/leads(/${ID})?`],
  ["Deuda", `debts(/${ID})?`], ["Pago", `debts/${ID}/payments`], ["Cobro", "charges"], ["Gasto", "expenses"],
  ["Meta", `finances/goals(/${ID})?`], ["Cuenta por cobrar", "finances/receivables"],
  ["Expediente", `expedientes(/${ID})?`], ["Balance", `expedientes/${ID}/balance(/gastos)?`],
  ["Documento", "expedientes/(carpetas|documentos)"],
  ["Renta", `rentas/(cargos|contratos(/${ID})?)`], ["Contrato", "contratos"],
  ["Hoja de cálculo", `hojas(/${ID})?`], ["Volante", `volantes(/${ID})?`],
  ["Proveedor", `suppliers(/${ID}(/services(/${ID})?)?)?`], ["Sucursal", `branches(/${ID}(/inventory)?)?`],
  ["Registro comercial", `commercial/(campaigns|marketplace-orders|service-costs)(/${ID})?`],
  ["Orden de servicio", `service-orders/${ID}`], ["Segmento", "segments/saved"],
  ["Insumos", `modulo-insumos(/(elaboraciones|instructivos|insumos)(/${ID})?)?`],
  ["Conocimiento del agente", `kb(/${ID})?`],
].map(([label, path]) => [label, new RegExp(`^/api/${path}$`)]);

/** Rutas que encajan arriba por su forma, pero no guardan nada. */
const NOT_SAVEABLE = /^\/api\/(volantes\/pdf|catalog\/(landing|flyer|import|location-from-map-url|export)|contacts\/(import|export))$/;

const SECRET_FIELD = /"[^"]*(password|contrase|secret|token|api_?key)[^"]*"\s*:/i;

// ---------------------------------------------------------------- Reglas puras

function isAppPage(pathname) {
  return APP_PAGES.includes(pathname.split("/")[1]);
}

/** Las pantallas de Ajustes enseñan conexiones y claves: no dejan copia. */
function isCopyablePage(pathname) {
  return isAppPage(pathname) && pathname.split("/")[1] !== "settings";
}

function isCopyableRead(pathname) {
  return pathname.startsWith("/api/") && !PASS_THROUGH.test(pathname) && !PRIVATE_READ.test(pathname);
}

function saveableLabel(method, pathname) {
  if (method === "DELETE" || NOT_SAVEABLE.test(pathname)) return null;
  return SAVEABLE.find(([, path]) => path.test(pathname))?.[0] ?? null;
}

/**
 * Next manda 200 antes de terminar la pantalla; si algo falla a media página, el
 * error va dentro del HTML. Esa versión no se guarda.
 */
function isHealthyHtml(html) {
  return html.includes("</html>") && !/data-dgst="(?!BAILOUT)/.test(html) && !/\$RX\("[^"]*","(?!BAILOUT)/.test(html);
}

const SUMMARY_FIELDS = [
  "name", "nombre", "title", "titulo", "text", "body", "subject", "concepto", "description", "descripcion",
  "content", "message", "caption", "notes", "notas", "phone", "amount", "monto",
];

/** Unas palabras de lo que escribió, para reconocerlo en la lista. */
function summarize(contentType, text) {
  if (!contentType.includes("application/json")) return "";
  let data;
  try { data = JSON.parse(text); } catch { return ""; }
  if (!data || typeof data !== "object") return "";
  const values = SUMMARY_FIELDS
    .map((field) => data[field])
    .filter((value) => (typeof value === "string" && value.trim()) || typeof value === "number")
    .slice(0, 3)
    .map((value) => String(value).trim().replace(/\s+/g, " "));
  const summary = values.join(" · ");
  return summary.length > 120 ? `${summary.slice(0, 119)}…` : summary;
}

// ---------------------------------------------------------------- Base local

let database;
function db() {
  database ??= new Promise((resolve, reject) => {
    const open = indexedDB.open("crm-dispositivo", 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("meta");
      open.result.createObjectStore("pending", { keyPath: "id" });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => { database = undefined; reject(open.error); };
  });
  return database;
}

async function idb(store, mode, run) {
  const connection = await db();
  return new Promise((resolve, reject) => {
    const tx = connection.transaction(store, mode);
    const request = run(tx.objectStore(store));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

const getMeta = (key) => idb("meta", "readonly", (s) => s.get(key)).catch(() => undefined);
const setMeta = (key, value) => idb("meta", "readwrite", (s) => s.put(value, key)).catch(() => undefined);
const allPending = () => idb("pending", "readonly", (s) => s.getAll()).catch(() => []);
const deletePending = (id) => idb("pending", "readwrite", (s) => s.delete(id));

// ---------------------------------------------------------------- ¿Está caído?

/** El navegador apaga este proceso cuando quiere: el estado vive también en disco. */
const state = { downSince: null, lastWrite: 0, owner: null };
let loaded;
function ready() {
  loaded ??= Promise.all([getMeta("downSince"), getMeta("lastWrite"), getMeta("owner")]).then(([down, write, owner]) => {
    state.downSince = down ?? null;
    state.lastWrite = write ?? 0;
    state.owner = owner ?? null;
  });
  return loaded;
}

async function broadcast(message) {
  for (const client of await self.clients.matchAll({ type: "window" })) client.postMessage(message);
}

async function setDown(down) {
  await ready();
  if (down === (state.downSince !== null)) return;
  state.downSince = down ? Date.now() : null;
  await setMeta("downSince", state.downSince);
  await broadcast({ type: "state", downSince: state.downSince });
}

let probing = null;
let probedAt = 0;
let probedDown = false;
/** Pregunta al latido. Varias peticiones fallando a la vez comparten la pregunta. */
function isDown() {
  if (probing) return probing;
  if (Date.now() - probedAt < PROBE_REUSE) return Promise.resolve(probedDown);
  probing = (async () => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), PROBE_TIMEOUT);
    let down = true;
    try {
      const res = await fetch("/api/health", { cache: "no-store", credentials: "omit", signal: abort.signal });
      down = !(res.ok && (await res.json()).ok === true);
    } catch {
      // Sin respuesta a tiempo, o algo que no es el CRM contestó por él.
    } finally {
      clearTimeout(timer);
    }
    probedAt = Date.now();
    probedDown = down;
    await setDown(down);
    return down;
  })().finally(() => { probing = null; });
  return probing;
}

const settled = (promise) => promise.then((response) => ({ response }), (error) => ({ error }));

const SLOW = Symbol("slow");
function settledWithin(promise, ms) {
  let timer;
  return Promise.race([
    settled(promise),
    new Promise((resolve) => { timer = setTimeout(() => resolve(SLOW), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Pide a la red sin quedarse colgado: si tarda, pregunta al latido y, si el
 * servidor está caído, cancela. Cancelar importa: el navegador abre pocas
 * conexiones, y las que se quedan esperando impiden notar que ya volvió.
 */
async function ask(input, init, patience, signal) {
  const abort = new AbortController();
  signal?.addEventListener("abort", () => abort.abort());
  const live = fetch(input, { ...init, signal: abort.signal });
  for (;;) {
    const result = await settledWithin(live, patience);
    if (result !== SLOW) return result;
    if (!(await isDown())) continue;
    abort.abort();
    return { down: true };
  }
}

// ---------------------------------------------------------------- Copias

/** Cambia al borrar: lo que iba en camino de otra sesión ya no se guarda. */
let epoch = 0;

async function putCopy(key, body, contentType, startedEpoch) {
  if (body.length > MAX_COPY_CHARS || startedEpoch !== epoch) return;
  const cache = await caches.open(COPIES);
  await cache.put(key, new Response(body, { headers: { "content-type": contentType, [SAVED_AT]: String(Date.now()) } }));
  if (startedEpoch !== epoch) { await cache.delete(key); return; }
  await trim(cache, MAX_COPIES);
}

async function trim(cache, max) {
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((key) => cache.delete(key)));
}

async function getCopy(key) {
  const copy = await (await caches.open(COPIES)).match(key).catch(() => undefined);
  if (!copy) return null;
  return Date.now() - Number(copy.headers.get(SAVED_AT)) < COPY_MAX_AGE ? copy : null;
}

const keyOf = (url) => url.pathname + url.search;
const noStore = (response) => (response.headers.get("cache-control") ?? "").includes("no-store");

async function keepRead(url, response, startedEpoch) {
  const type = response.headers.get("content-type") ?? "";
  if (response.status !== 200 || !type.includes("application/json") || noStore(response) || !isCopyableRead(url.pathname)) return;
  await putCopy(keyOf(url), await response.text(), type, startedEpoch);
}

async function keepPage(url, response, startedEpoch) {
  const type = response.headers.get("content-type") ?? "";
  if (response.status !== 200 || response.redirected || !type.includes("text/html") || !isCopyablePage(url.pathname)) return;
  const html = await response.text();
  if (isHealthyHtml(html)) await putCopy(keyOf(url), html, type, startedEpoch);
}

/** Borra lo que se veía. Lo escrito sin guardar solo se borra si se pide. */
async function wipe({ pending = false } = {}) {
  epoch++;
  await caches.delete(COPIES);
  if (pending) await idb("pending", "readwrite", (s) => s.clear()).catch(() => undefined);
}

async function purgeOld() {
  const cache = await caches.open(COPIES);
  for (const key of await cache.keys()) {
    const copy = await cache.match(key);
    if (copy && Date.now() - Number(copy.headers.get(SAVED_AT)) >= COPY_MAX_AGE) await cache.delete(key);
  }
  for (const item of await allPending()) {
    if (Date.now() - item.at >= PENDING_MAX_AGE) await deletePending(item.id).catch(() => undefined);
  }
}

/**
 * ¿Sigue abierta la sesión? Solo un 401 de la API lo niega; que una pantalla
 * mande a /login no basta, porque saturado también lo hace.
 */
async function sessionStatus() {
  const res = await fetch("/api/conversations/unread", { cache: "no-store" }).catch(() => null);
  if (res?.status === 401) return "closed";
  return res && res.status < 500 ? "open" : "unknown";
}

async function serve(copy, clientId) {
  const message = { type: "copy" };
  // Guardó algo y la lista que ve es anterior: sin este aviso lo capturaría otra vez.
  if (state.lastWrite > Number(copy.headers.get(SAVED_AT))) message.missingLastSave = true;
  const client = clientId ? await self.clients.get(clientId) : null;
  client?.postMessage(message);
  return copy;
}

function serverDown(message) {
  return Response.json({ error: { code: "server_down", message } }, { status: 503 });
}

const notKeptHere = () => serverDown("El CRM no responde y esto todavía no estaba guardado en este dispositivo.");

// ---------------------------------------------------------------- Lecturas

async function handleRead(event, url) {
  const request = event.request;
  await ready();
  const startedEpoch = epoch;
  const copy = isCopyableRead(url.pathname) ? await getCopy(keyOf(url)) : null;
  if (state.downSince && copy) {
    event.waitUntil(isDown());
    return serve(copy, event.clientId);
  }
  if (state.downSince && (await isDown())) return notKeptHere();

  const result = await ask(request, {}, SLOW_READ, request.signal);
  if (result.down) return copy ? serve(copy, event.clientId) : notKeptHere();
  if (result.error) {
    if (request.signal.aborted || result.error.name === "AbortError") throw result.error;
    if (await isDown()) {
      return copy ? serve(copy, event.clientId) : notKeptHere();
    }
    return fetch(request).catch((error) => { if (copy) return serve(copy, event.clientId); throw error; });
  }
  const { response } = result;
  if (response.status === 401) {
    await wipe();
    return response;
  }
  if (response.status >= 500 && copy && (response.status !== 500 || (await isDown()))) {
    event.waitUntil(isDown());
    return serve(copy, event.clientId);
  }
  event.waitUntil(keepRead(url, response.clone(), startedEpoch).catch(() => undefined));
  return response;
}

async function handlePage(event, url) {
  await ready();
  const startedEpoch = epoch;
  const copy = await getCopy(keyOf(url));
  if (state.downSince && copy) {
    event.waitUntil(isDown());
    return copy;
  }
  if (state.downSince && (await isDown())) return pageFallback(url);

  const { request } = event;
  // Una navegación no admite cancelarse; se pide lo mismo como petición normal.
  const result = await ask(url.href, {
    headers: { accept: request.headers.get("accept") ?? "text/html" },
    cache: request.cache, credentials: "same-origin", redirect: "manual", referrer: request.referrer || "about:client",
  }, SLOW_READ);
  if (result.down) return copy ?? pageFallback(url);
  if (result.error) {
    await isDown();
    return copy ?? pageFallback(url);
  }
  const { response } = result;
  if (response.type === "opaqueredirect") {
    const session = await sessionStatus();
    if (session === "closed") await wipe();
    if (session === "unknown" && (await isDown())) return copy ?? pageFallback(url);
    return response;
  }
  if (response.status >= 500 && (await isDown())) return copy ?? pageFallback(url);
  event.waitUntil(keepPage(url, response.clone(), startedEpoch).catch(() => undefined));
  return response;
}

/** Sin copia exacta: la misma pantalla sin filtros, y si no, una explicación. */
async function pageFallback(url) {
  if (url.search && (await getCopy(url.pathname))) return Response.redirect(new URL(url.pathname, url).href, 302);
  if (url.pathname === "/") {
    for (const page of ["/inicio", "/inbox", "/dashboard", "/contacts"]) {
      if (await getCopy(page)) return Response.redirect(new URL(page, url).href, 302);
    }
  }
  return new Response(UNAVAILABLE_PAGE, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

const UNAVAILABLE_PAGE = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CRM ARVEO</title>
<style>
:root{color-scheme:light dark}
body{margin:0;min-height:100dvh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:Canvas;color:CanvasText}
main{max-width:26rem;padding:24px;text-align:center;line-height:1.5}
h1{font-size:1.25rem;margin:0 0 8px}
button{font:inherit;font-weight:600;min-height:44px;margin:16px 4px 0;padding:0 20px;border-radius:999px;border:1px solid GrayText;background:transparent;color:inherit;cursor:pointer}
</style></head><body><main role="alert">
<h1>Esta pantalla no está guardada aquí</h1>
<p>El CRM no responde por el momento y esta pantalla no se había abierto en este dispositivo. Las que ya usaste sí se pueden ver.</p>
<button onclick="history.back()">Volver</button><button onclick="location.reload()">Reintentar</button>
</main><script>
setInterval(function(){fetch("/api/health",{cache:"no-store"}).then(function(r){if(r.ok)location.reload()}).catch(function(){})},15000+Math.random()*5000)
</script></body></html>`;

/**
 * Cambio de pantalla sin recargar. Si falla, Next vuelve a pedirla como página
 * completa y ahí `handlePage` entrega la copia.
 */
async function handleTransition(event, url) {
  await ready();
  if (state.downSince) {
    const down = isDown();
    if ((await getCopy(url.pathname)) || (await down)) return Response.error();
  }
  const result = await ask(event.request, {}, SLOW_READ, event.request.signal);
  if (result.down) return Response.error();
  if (result.error) throw result.error;
  const { response } = result;
  if (response.redirected && new URL(response.url).pathname === "/login") {
    const session = await sessionStatus();
    if (session === "closed") await wipe();
    if (session === "unknown" && (await isDown())) return Response.error();
  }
  return response;
}

async function handleAsset(event) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (response.status === 200) {
    const copy = response.clone();
    event.waitUntil(cache.put(event.request, copy).then(() => trim(cache, MAX_ASSETS)).catch(() => undefined));
  }
  return response;
}

// ---------------------------------------------------------------- Guardados

async function fingerprint(method, url, contentType, bytes) {
  let text = new TextDecoder("latin1").decode(bytes);
  // El separador de un formulario con archivos cambia en cada intento.
  const boundary = /boundary=([^;]+)/.exec(contentType)?.[1];
  if (boundary) text = text.split(boundary).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${method} ${url}\n${text}`));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Deja lo escrito en este dispositivo. `doubtful`: pudo alcanzar a guardarse. */
async function keepPending(request, url, label, doubtful) {
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_PENDING_BYTES) return false;
  const contentType = request.headers.get("content-type") ?? "";
  const text = contentType.includes("application/json") ? new TextDecoder().decode(bytes) : "";
  if (SECRET_FIELD.test(text)) return false;
  const path = keyOf(url);
  const print = await fingerprint(request.method, path, contentType, bytes);
  for (const item of await allPending()) {
    // El mismo intento otra vez, o una versión más nueva del mismo archivo completo.
    const replaced = item.print === print || (request.method === "PUT" && item.method === "PUT" && item.url === path);
    if (!replaced) continue;
    doubtful ||= item.doubtful;
    await deletePending(item.id);
  }
  await idb("pending", "readwrite", (s) => s.put({
    id: crypto.randomUUID(), owner: state.owner, at: Date.now(), method: request.method, url: path,
    contentType, body: bytes, print, label, summary: summarize(contentType, text), doubtful, error: null,
  }));
  return true;
}

/** Lo guardó desde el propio formulario: ya no está pendiente. */
async function forgetPending(request, url) {
  const items = (await allPending()).filter((item) => item.url === keyOf(url) && item.method === request.method);
  if (!items.length) return;
  const print = await fingerprint(request.method, keyOf(url), request.headers.get("content-type") ?? "", await request.arrayBuffer());
  const done = items.filter((item) => item.print === print || request.method === "PUT");
  for (const item of done) await deletePending(item.id);
  if (done.length) await broadcast({ type: "pending" });
}

async function refuseWrite(event, spare, url, label, doubtful) {
  // Marcar leído pasa solo al abrir un chat: nadie lo pidió, no se avisa.
  const quiet = event.request.method === "PATCH" && /^\/api\/conversations\/[^/]+$/.test(url.pathname);
  const kept = label ? await keepPending(spare, url, label, doubtful).catch(() => false) : false;
  if (!quiet) await broadcast({ type: "write-failed", kept, doubtful });
  if (kept) await broadcast({ type: "pending" });
  if (kept) return serverDown("El CRM no responde. Todavía no se guardó: lo que escribiste quedó en «Sin guardar», en este dispositivo.");
  return serverDown(doubtful
    ? "El CRM dejó de responder y no sabemos si el cambio se hizo. Revísalo cuando vuelva, antes de repetirlo."
    : "El CRM no responde. El cambio no se hizo; inténtalo de nuevo en unos minutos.");
}

async function noteSaved(spare, url) {
  state.lastWrite = Date.now();
  await setMeta("lastWrite", state.lastWrite);
  if (spare) await forgetPending(spare, url);
}

async function handleWrite(event, url) {
  const request = event.request;
  const label = saveableLabel(request.method, url.pathname);
  const spare = label ? request.clone() : null;
  await ready();
  // Ya se sabe caído: ni se envía, así que es seguro que no se guardó.
  if (state.downSince && (await isDown())) return refuseWrite(event, spare, url, label, false);

  const result = await ask(request, {}, SLOW_WRITE, request.signal);
  if (result.down) return refuseWrite(event, spare, url, label, true);
  if (result.error) {
    if (request.signal.aborted) throw result.error;
    await isDown();
    return refuseWrite(event, spare, url, label, true);
  }
  const { response } = result;
  if (response.ok) {
    if (label) event.waitUntil(noteSaved(spare, url));
    return response;
  }
  if (response.status === 401) await wipe();
  if (response.status >= 500) {
    // Un error del CRM viene en JSON; si no, contestó el servidor de enfrente.
    const fromProxy = response.status !== 500 && !(response.headers.get("content-type") ?? "").includes("application/json");
    if (fromProxy || (await isDown())) return refuseWrite(event, spare, url, label, true);
  }
  return response;
}

async function sendPending(id) {
  const item = (await allPending()).find((entry) => entry.id === id);
  if (!item || item.owner !== state.owner) return { ok: false, error: "Ya no está en la lista." };
  let error;
  let doubtful = item.doubtful;
  if (await isDown()) {
    error = "El CRM todavía no responde.";
  } else {
    try {
      const res = await fetch(item.url, {
        method: item.method, body: item.body, headers: item.contentType ? { "content-type": item.contentType } : {},
      });
      if (res.ok) {
        await deletePending(id);
        await noteSaved(null);
        await broadcast({ type: "pending" });
        return { ok: true };
      }
      const data = await res.json().catch(() => null);
      error = data?.error?.message ?? `El CRM no lo aceptó (error ${res.status}).`;
      if (res.status >= 500) doubtful = true;
    } catch {
      error = "Se cortó la conexión al enviarlo.";
      doubtful = true;
    }
  }
  await idb("pending", "readwrite", (s) => s.put({ ...item, error, doubtful }));
  await broadcast({ type: "pending" });
  return { ok: false, error };
}

// ---------------------------------------------------------------- Conversación con la app

async function warmPage(url) {
  if (state.downSince || !isCopyablePage(url.pathname)) return;
  const copy = await getCopy(keyOf(url));
  if (copy && Date.now() - Number(copy.headers.get(SAVED_AT)) < PAGE_REFRESH) return;
  const startedEpoch = epoch;
  await keepPage(url, await fetch(url, { redirect: "manual" }), startedEpoch);
}

async function hello({ owner, url, reads }) {
  if (state.owner !== owner) {
    await wipe();
    for (const item of await allPending()) {
      if (item.owner !== owner) await deletePending(item.id).catch(() => undefined);
    }
    state.owner = owner;
    await setMeta("owner", owner);
  }
  await purgeOld();
  await warmReads(reads);
  await warmPage(new URL(url, self.location.origin));
}

/** La primera visita carga sus datos antes de que exista este proceso. */
async function warmReads(reads) {
  if (state.downSince) return;
  for (const read of reads) {
    const target = new URL(read, self.location.origin);
    if (!isCopyableRead(target.pathname) || (await getCopy(keyOf(target)))) continue;
    const startedEpoch = epoch;
    await keepRead(target, await fetch(target), startedEpoch);
  }
}

const pendingFor = async () => (await allPending())
  .filter((item) => item.owner === state.owner)
  .sort((a, b) => a.at - b.at)
  .map(({ id, at, label, summary, doubtful, error }) => ({ id, at, label, summary, doubtful, error }));

async function onMessage(event) {
  const message = event.data ?? {};
  const reply = (value) => event.ports[0]?.postMessage(value);
  await ready();
  switch (message.type) {
    case "hello":
      reply({ downSince: state.downSince });
      return hello(message);
    case "reads": return warmReads(message.reads);
    case "page": return warmPage(new URL(message.url, self.location.origin));
    case "check": await isDown(); return reply({ downSince: state.downSince });
    case "has-copy": return reply(Boolean(state.downSince && (await getCopy(message.url))));
    case "wipe": await wipe({ pending: true }); return reply(true);
    case "pending": return reply(await pendingFor());
    case "send": return reply(await sendPending(message.id));
    case "discard": await deletePending(message.id); await broadcast({ type: "pending" }); return reply(true);
  }
}

// ---------------------------------------------------------------- Avisos al celular

/** Solo se abren pantallas del propio CRM, venga lo que venga en el aviso. */
function noticeUrl(href) {
  try {
    const url = new URL(typeof href === "string" ? href : "/notificaciones", self.location.origin);
    if (url.origin === self.location.origin && isAppPage(url.pathname)) return url.href;
  } catch { /* una dirección rota */ }
  return new URL("/notificaciones", self.location.origin).href;
}

async function showNotice(event) {
  let data = {};
  try { data = event.data?.json() ?? {}; } catch { /* sin contenido legible */ }
  // Apple retira el permiso a quien recibe y no muestra: siempre se enseña algo.
  const tag = String(data.tag || "aviso");
  const alarm = Number.isInteger(data.ring);
  const previous = alarm ? await self.registration.getNotifications().catch(() => []) : [];
  await self.registration.showNotification(String(data.title || "Aviso de Arveo").slice(0, 120), {
    body: String(data.body || "Toca para ver el detalle.").slice(0, 200),
    icon: "/api/branding/app-icon?size=192",
    // Cada timbrazo lleva su etiqueta para que vuelva a sonar; el anterior se quita.
    tag: alarm ? `${tag}#${data.ring}` : tag,
    renotify: true,
    ...(alarm ? { requireInteraction: true, vibrate: [500, 200, 500, 200, 500, 200, 900] } : {}),
    lang: "es",
    data: { id: typeof data.id === "string" ? data.id : null, href: data.href },
  });
  for (const notice of previous) if (notice.tag.startsWith(`${tag}#`) && notice.tag !== `${tag}#${data.ring}`) notice.close();
  if (Number.isInteger(data.badge)) await (data.badge > 0 ? self.navigator.setAppBadge?.(data.badge) : self.navigator.clearAppBadge?.())?.catch(() => undefined);
}

async function openNotice(event) {
  const { id, href } = event.notification.data ?? {};
  event.notification.close();
  const url = noticeUrl(href);
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const open = windows.find((client) => isAppPage(new URL(client.url).pathname));
  if (open) {
    await open.focus().catch(() => undefined);
    // La pantalla cambia sola: así no se pierde lo que se estaba escribiendo sin preguntar.
    open.postMessage({ type: "open", url });
  } else await self.clients.openWindow(url);
  if (id) await postJson("/api/notifications/push/opened", { id }).catch(() => undefined);
}

const postJson = (url, body) => fetch(url, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** El navegador cambia la dirección de vez en cuando; se registra la nueva sin molestar. */
async function renewSubscription(event) {
  const old = event.oldSubscription;
  const options = old?.options ?? { userVisibleOnly: true, applicationServerKey: (await (await fetch("/api/notifications/push")).json()).publicKey };
  const fresh = event.newSubscription ?? await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: options.applicationServerKey });
  const { endpoint, keys } = fresh.toJSON();
  await postJson("/api/notifications/push", { endpoint, keys, replaces: old?.endpoint ?? null });
}

self.addEventListener("push", (event) => event.waitUntil(showNotice(event)));
self.addEventListener("notificationclick", (event) => event.waitUntil(openNotice(event)));
self.addEventListener("pushsubscriptionchange", (event) => event.waitUntil(renewSubscription(event).catch(() => undefined)));

// ---------------------------------------------------------------- Entradas

/** Sin la copia en el dispositivo, este archivo solo atiende avisos y no toca ninguna petición. */
const NOTICES_ONLY = String(self.location?.search ?? "").includes("solo-avisos");

/** Los sitios públicos (catálogos, chat incrustado) comparten dominio: no se tocan. */
function comesFromApp(request) {
  try {
    const from = new URL(request.referrer);
    return from.origin === self.location.origin && isAppPage(from.pathname);
  } catch {
    return false;
  }
}

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("crm-") && name !== COPIES && name !== ASSETS) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => event.waitUntil(onMessage(event).catch(() => event.ports[0]?.postMessage(null))));

self.addEventListener("fetch", (event) => {
  if (NOTICES_ONLY) return;
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    if (request.method === "GET" && (url.pathname === "/" || isAppPage(url.pathname))) event.respondWith(handlePage(event, url));
    return;
  }
  if (!comesFromApp(request)) return;
  if (request.method === "GET" && url.pathname.startsWith("/_next/static/")) return event.respondWith(handleAsset(event));
  if (request.method === "GET" && request.headers.get("rsc") && isAppPage(url.pathname)) return event.respondWith(handleTransition(event, url));
  if (!url.pathname.startsWith("/api/") || PASS_THROUGH.test(url.pathname)) return;
  if (request.method === "GET") {
    // Fotos y documentos ya los guarda el navegador por su cuenta.
    if (request.destination === "") event.respondWith(handleRead(event, url));
    return;
  }
  if (request.method !== "HEAD" && request.method !== "OPTIONS") event.respondWith(handleWrite(event, url));
});

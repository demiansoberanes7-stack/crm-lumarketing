/**
 * E2E de ADS: conectar página e Instagram, publicar y programar desde una
 * propiedad, sin duplicados aunque Meta falle a la mitad, permisos del asesor,
 * otra empresa y pantalla en computadora y teléfono.
 * Guion: tests/e2e/us-publicaciones.md
 *
 * Trae su propio Graph de mentira: la app debe arrancar con
 * META_GRAPH_BASE_URL=http://127.0.0.1:4010, FUNCIONES_NUEVAS=ads y
 * ALLOW_SIGNUP=true. Necesita DATABASE_URL para adelantar el reloj.
 * SHOTS=<carpeta> guarda capturas.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import postgres from "postgres";
import sharp from "sharp";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL;
const SHOTS = process.env.SHOTS;
const local = (url) => ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-publicaciones solo corre contra localhost y una base local");
const sql = postgres(DB, { max: 1, onnotice: () => undefined });

let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures += 1; console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 600)}`}`); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(read, accept, timeout = 40_000) {
  const end = Date.now() + timeout;
  let value;
  do { value = await read(); if (accept(value)) return value; await wait(300); } while (Date.now() < end);
  return value;
}
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const email = (name) => `${name}-${run}@e2e.test`;
const key = () => `k${Math.random().toString(36).slice(2, 14)}${Date.now()}`;

// ── Meta de mentira ──
const TOKEN = "token-de-prueba-9876";
const PAGE_TOKEN = "token-de-la-pagina";
/** Fallas de una sola vez, por operación: down | cut | cut-after | expired */
const faults = {};
const seen = [];
const photos = new Map();
const posts = new Map();
const containers = new Map();
const videos = new Map();
/** Reels e historias: se suben, se cierran y Meta los procesa después. */
const moments = new Map();
const stories = [];
/** Un MP4 mínimo con el índice al final, como los del teléfono. */
const atom = (type, ...parts) => { const body = Buffer.concat(parts); const head = Buffer.alloc(8); head.writeUInt32BE(body.length + 8); head.write(type, 4, "latin1"); return Buffer.concat([head, body]); };
const words = (...values) => { const out = Buffer.alloc(values.length * 4); values.forEach((value, at) => out.writeUInt32BE(value, at * 4)); return out; };
const FRAME = "cuadro-de-prueba";
const clip = (seconds) => {
  const type = atom("ftyp", Buffer.from("isom"), words(512), Buffer.from("isommp41"));
  return Buffer.concat([type, atom("mdat", Buffer.from(FRAME)),
    atom("moov", atom("mvhd", words(0, 0, 0, 1000, seconds * 1000)), atom("trak", atom("mdia", atom("minf", atom("stbl", atom("stco", words(0, 1, type.length + 8)))))))]);
};
/** Lo baja sin sesión y exige lo que pide Instagram: índice al principio y posiciones correctas. */
async function fetchVideo(address) {
  const res = await fetch(address).catch(() => null);
  if (!res?.ok || res.headers.get("content-type") !== "video/mp4") return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  const index = bytes.indexOf("stco");
  if (!bytes.includes(FRAME)) return bytes.indexOf("moov") < bytes.indexOf("mdat") ? bytes : null;
  return bytes.indexOf("moov") < bytes.indexOf("mdat") && bytes.toString("utf8", bytes.readUInt32BE(index + 12), bytes.readUInt32BE(index + 12) + FRAME.length) === FRAME ? bytes : null;
}
let serial = 1000;
const graph = createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", async () => {
    const reply = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const fail = (status, code, message) => reply(status, { error: { message, code, type: "OAuthException" } });
    const url = new URL(req.url, "http://graph");
    const path = url.pathname.replace(/^\/v\d+\.\d+\//, "");
    const token = (req.headers.authorization ?? "").replace(/^(Bearer|OAuth) /, "");
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    const op = path === "me/accounts" ? "accounts" : path.startsWith("555/") || path.startsWith("777/") ? path.split("/")[1] : req.method === "DELETE" ? "delete" : "read";
    seen.push({ op, method: req.method, path, token, body, inUrl: [TOKEN, PAGE_TOKEN].some((secret) => req.url.includes(secret)) });
    const fault = faults[op];
    if (fault) {
      delete faults[op];
      if (fault === "down") return fail(503, 2, "Service temporarily unavailable");
      if (fault === "expired") return fail(401, 190, "Session has expired");
      if (fault === "denied") return fail(403, 200, "(#200) Requires pages_manage_posts");
      if (fault === "cut") return res.destroy();
    }
    /** La foto se descarga como lo hace Meta: sin sesión y por su dirección. */
    const download = async (address) => {
      const image = await fetch(address).catch(() => null);
      if (!image?.ok || image.headers.get("content-type") !== "image/jpeg") return null;
      const { width, height, format } = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
      return { width, height, format };
    };
    if (path === "me/accounts") return token === TOKEN ? reply(200, { data: [{ id: "555", name: "Lumbre Inmobiliaria", instagram_business_account: { id: "777", username: "lumbre.inmobiliaria" } }, { id: "556", name: "Página sin Instagram" }] }) : fail(401, 190, "Bad token");
    if (path === "555" || path === "556") return reply(200, { id: path, access_token: PAGE_TOKEN });
    if (token !== PAGE_TOKEN) return fail(403, 200, "Requires page token");
    const id = String(serial++);
    if (/^555\/video_(reels|stories)$/.test(path)) {
      if (body.upload_phase === "start") {
        moments.set(id, { kind: op, reads: 0 });
        return reply(200, { video_id: id, upload_url: `http://${req.headers.host}/video-upload/${id}` });
      }
      const video = moments.get(body.video_id);
      Object.assign(video, { finished: (video.finished ?? 0) + 1, state: body.video_state, description: body.description });
      return fault === "cut-after" ? res.destroy() : reply(200, { success: true, post_id: `p${body.video_id}` });
    }
    if (path.startsWith("/video-upload/")) {
      const video = moments.get(path.split("/").at(-1));
      const file = await fetch(req.headers.file_url, { headers: { range: "bytes=0-11" } }).catch(() => null);
      video.file = file?.status === 206 && file.headers.get("content-type") === "video/mp4" ? file.headers.get("content-range") : null;
      return video.file ? reply(200, { success: true }) : fail(400, 100, "Could not read the video");
    }
    if (moments.has(path)) {
      const video = moments.get(path);
      video.reads += 1;
      if (video.description?.includes("sin calidad")) return reply(200, { id: path, status: { video_status: "error", processing_phase: { status: "error", errors: [{ message: "Resolution too low" }] }, publishing_phase: { status: "not_started" } } });
      return reply(200, { id: path, permalink_url: `/reel/${path}/`, status: { video_status: "ready", publishing_phase: { status: video.finished && video.reads > 1 ? "complete" : "in_progress" } } });
    }
    if (path === "555/photo_stories") {
      stories.push({ ...body, photo: photos.get(body.photo_id) });
      return reply(200, { success: true, post_id: `555_${id}` });
    }
    if (path === "555/photos") {
      const image = await download(body.url);
      if (!image) return fail(400, 324, "Missing or invalid image file");
      photos.set(id, { ...image, ...body });
      return reply(200, { id });
    }
    if (path === "555/feed") {
      const postId = `555_${id}`;
      const scheduled = body.unpublished_content_type === "SCHEDULED";
      if (scheduled && body.scheduled_publish_time * 1000 < Date.now() + 10 * 60_000) return fail(400, 100, "Invalid scheduled time");
      posts.set(postId, { ...body, is_published: !scheduled });
      return fault === "cut-after" ? res.destroy() : reply(200, { id: postId });
    }
    if (path === "777/media") {
      if (body.video_url && !await fetchVideo(body.video_url)) return fail(400, 9004, "Only photo or video can be accepted as media type");
      if (body.image_url && !await download(body.image_url)) return fail(400, 9004, "Only photo or video can be accepted as media type");
      // La primera consulta todavía la está preparando.
      containers.set(id, { ...body, reads: 0, status_code: "IN_PROGRESS" });
      return reply(200, { id });
    }
    if (path === "777/media_publish") {
      const container = containers.get(body.creation_id);
      if (container.status_code === "PUBLISHED") return fail(400, 9, "duplicate");
      container.status_code = "PUBLISHED";
      container.published = (container.published ?? 0) + 1;
      return fault === "cut-after" ? res.destroy() : reply(200, { id: `ig${id}` });
    }
    if (path === "555/videos") {
      const clip = await fetchVideo(body.file_url);
      if (!clip) return fail(400, 389, "Unable to fetch video file from URL");
      videos.set(id, { ...body, reads: 0 });
      return reply(200, { id });
    }
    if (videos.has(path)) {
      const clip = videos.get(path);
      return reply(200, { id: path, status: { video_status: clip.broken ? "error" : ++clip.reads > 1 ? "ready" : "processing" }, permalink_url: `/reel/${path}/` });
    }
    if (posts.has(path)) {
      if (req.method === "DELETE") { posts.delete(path); return reply(200, { success: true }); }
      return reply(200, { id: path, is_published: posts.get(path).is_published, permalink_url: `https://www.facebook.com/${path}` });
    }
    if (containers.has(path)) {
      const container = containers.get(path);
      if (container.status_code === "IN_PROGRESS" && ++container.reads > 1) container.status_code = "FINISHED";
      return reply(200, { id: path, status_code: container.status_code });
    }
    if (path.startsWith("ig")) return reply(200, { id: path, permalink: `https://www.instagram.com/p/${path}/` });
    return fail(404, 100, "Unsupported get request. Object does not exist");
  });
});
await new Promise((resolve, reject) => graph.once("error", reject).listen(Number(process.env.E2E_GRAPH_PORT ?? 4010), "127.0.0.1", resolve));
const feeds = () => seen.filter((call) => call.op === "feed");

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
async function person(options = {}) {
  const context = await browser.newContext({ baseURL: BASE, locale: "es-MX", timezoneId: "America/Mexico_City", viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, ...options });
  const call = async (path, method = "GET", data, multipart) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}), ...(multipart ? { multipart } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const api = async (...args) => {
    const res = await call(...args);
    if (res.status >= 400) throw new Error(`${args[1] ?? "GET"} ${args[0]}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  return { context, call, api };
}
const shown = (locator, timeout = 15_000) => locator.waitFor({ timeout }).then(() => true, () => false);
const house = (sky, wall, width = 1600, height = 1200) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1600 1200" preserveAspectRatio="xMidYMid slice"><rect width="1600" height="1200" fill="${sky}"/><circle cx="1330" cy="210" r="90" fill="#fff4c2"/><rect y="860" width="1600" height="340" fill="#7da35a"/><rect x="380" y="470" width="840" height="430" fill="${wall}"/><path d="M320 490 800 210l480 280z" fill="#7a4632"/><rect x="730" y="660" width="140" height="240" fill="#4c3325"/><rect x="460" y="580" width="180" height="150" fill="#d8ecf5" stroke="#fff" stroke-width="14"/><rect x="960" y="580" width="180" height="150" fill="#d8ecf5" stroke="#fff" stroke-width="14"/></svg>`)).png().toBuffer();

try {
  const owner = await person();
  await owner.api("/api/auth/sign-up/email", "POST", { email: email("duena"), password: PASSWORD, name: "Dueña Lumbre" });
  await owner.api("/api/auth/organization", "POST", { name: `Lumbre ${run}` });
  await owner.api("/api/settings/team", "POST", { name: "Marta Asesora", email: email("marta"), password: PASSWORD, role: "member" });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${email("duena")}`;
  const { product } = await owner.api("/api/catalog", "POST", { name: "Casa Jacarandas", tipo: "inmueble", price: 485000000, description: "Casa de dos plantas con jardín, cocina integral y mucha luz natural.",
    caracteristicas: { Operación: "Venta", Ubicación: "Colonia Jardines", Calle: "Pilares 123", Recámaras: "3", Baños: "2", Propietario: "Juan Secreto" } });
  for (const [sky, wall, width, height] of [["#8ec5e8", "#f3e3c8", 1600, 1200], ["#f0b98d", "#dfe7ea", 1200, 1600], ["#9fb7d9", "#e9c9b0", 1600, 700]]) {
    await owner.api(`/api/catalog/${product.id}/images`, "POST", undefined, { file: { name: "casa.png", mimeType: "image/png", buffer: await house(sky, wall, width, height) } });
  }
  await owner.api("/api/catalog/landing", "PATCH", { enabled: true });

  const board = (who = owner) => who.api("/api/publicaciones");
  const find = async (id, who = owner) => (await board(who)).posts.find((post) => post.id === id);
  const settled = (id) => until(() => find(id), (post) => post && post.state !== "enviando");
  const draft = (more = {}) => ({ requestKey: key(), body: `Texto ${key()}`, link: "", productId: null, photos: [], facebook: true, instagram: false, action: "publicar", ...more });
  const create = async (more) => (await owner.api("/api/publicaciones", "POST", draft(more))).id;
  const { timezone: timeZone } = await board();
  const soon = (hours) => {
    const parts = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" }).format(new Date(Date.now() + hours * 3_600_000));
    return { action: "programar", day: parts.slice(0, 10), time: parts.slice(11, 16) };
  };

  // ── Conectar ──
  const page = await owner.context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/publicaciones");
  const link = page.locator("[data-social-connection]");
  check("sin clave de Meta manda a la tarjeta donde se guarda", await shown(link.getByRole("link", { name: "Ir a Marketing" }), 60_000));
  check("sin página no deja publicar", (await owner.call("/api/publicaciones", "POST", draft())).status === 409);
  await owner.api("/api/integrations/meta_ads", "POST", { adAccountId: "act_1", accessToken: TOKEN });
  await page.reload();
  faults.accounts = "expired";
  await link.getByRole("button", { name: "Conectar página" }).click();
  check("una clave vencida se explica", await shown(link.getByText("La clave de Meta venció")));
  await link.getByRole("button", { name: "Conectar página" }).click();
  check("reconoce el Instagram de la página", await shown(link.getByText("@lumbre.inmobiliaria")));
  await link.getByRole("button", { name: "Guardar conexión" }).click();
  check("queda conectada con sus dos nombres", await shown(link.getByRole("button", { name: "Cambiar" })) && await link.getByText("Lumbre Inmobiliaria").isVisible());

  // ── Programar desde una propiedad ──
  await page.getByRole("button", { name: "Crear publicación" }).click();
  const dialog = page.locator("[data-step-dialog]");
  await dialog.locator(`[data-social-product="${product.id}"]`).click();
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await until(() => dialog.getByRole("heading", { name: "Fotos o video y texto" }).isVisible(), Boolean, 3_000);
  if (!await dialog.getByRole("heading", { name: "Fotos o video y texto" }).isVisible()) await dialog.getByRole("button", { name: "Siguiente" }).click();
  const text = await until(() => dialog.locator("[data-social-body]").inputValue(), Boolean);
  check("propone texto con precio y recámaras, sin calle ni propietario", /Casa Jacarandas/.test(text) && /4,850,000/.test(text) && /Recámaras: 3/.test(text) && !/Pilares|Secreto/.test(text), text);
  check("propone el enlace público y las tres fotos", /^http/.test(await dialog.locator('input[type="url"]').inputValue()) && await dialog.locator('[data-social-photo][aria-pressed="true"]').count() === 3);
  // En esta prueba el sitio es localhost, que no es un dominio válido para compartir.
  await dialog.locator('input[type="url"]').fill("https://ejemplo.mx/inventario/casa-jacarandas");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-fotos-y-texto.png` });
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await dialog.getByLabel("Qué hacer").selectOption("programar");
  await dialog.getByLabel("Hora", { exact: true }).fill("00:00");
  await dialog.getByLabel("Fecha").fill("2026-01-01");
  await dialog.getByRole("button", { name: "Programar publicación" }).click();
  check("una hora que ya pasó se explica", await shown(dialog.getByText("Elige una hora que falte al menos 10 minutos.")));
  const planned = soon(26);
  await dialog.getByLabel("Fecha").fill(planned.day);
  await dialog.getByLabel("Hora", { exact: true }).fill(planned.time);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-donde-y-cuando.png` });
  await dialog.getByRole("button", { name: "Programar publicación" }).click();
  const card = page.locator("[data-social-post]").first();
  await until(() => card.getAttribute("data-state").catch(() => null), (state) => state === "programada");
  const first = await until(async () => (await board()).posts[0], (post) => post?.channels.facebook.status === "scheduled");
  const [remoteId, remote] = [...posts][0] ?? [];
  check("Facebook la guarda programada a la hora pedida", first.channels.facebook.status === "scheduled" && remote?.published === false && remote.scheduled_publish_time * 1000 === Date.parse(first.scheduledAt), { first, remote });
  check("lleva las tres fotos subidas sin publicar, y el enlace en el texto", remote?.attached_media?.length === 3 && remote.attached_media.every(({ media_fbid: id }) => photos.get(id)?.temporary === true && photos.get(id).published === false) && remote.message.endsWith("/casa-jacarandas") && !remote.link, remote);
  check("Meta descarga cada foto en JPEG y en proporción válida", [...photos.values()].every(({ width, height, format }) => format === "jpeg" && width / height >= 0.799 && width / height <= 1.911), [...photos.values()]);
  check("Instagram espera su hora sin adelantar nada", first.channels.instagram.status === "waiting" && containers.size === 0);
  check("la hora se guarda en el horario del negocio", new Intl.DateTimeFormat("sv-SE", { timeZone, timeStyle: "short" }).format(new Date(first.scheduledAt)) === planned.time, [first.scheduledAt, planned]);

  // Llega la hora: Facebook la publicó solo e Instagram la manda el CRM.
  posts.get(remoteId).is_published = true;
  await sql`update social_post set scheduled_at = (now() at time zone 'UTC') - interval '3 minutes', facebook_try_at = (now() at time zone 'UTC'), instagram_try_at = (now() at time zone 'UTC') where id = ${first.id}`;
  const out = await until(() => find(first.id), (post) => post.state === "publicada" && post.channels.instagram.url !== null, 60_000);
  const carousel = [...containers.values()].find((item) => item.media_type === "CAROUSEL");
  check("a su hora queda publicada en los dos con su enlace", out.state === "publicada" && out.channels.facebook.url === `https://www.facebook.com/${remoteId}` && /instagram\.com\/p\//.test(out.channels.instagram.url ?? ""), out.channels);
  check("Instagram recibe un carrusel de tres con el texto sin enlace", carousel?.children.split(",").length === 3 && carousel.published === 1 && !carousel.caption.includes("https://"), carousel);
  check("Facebook no se repitió", feeds().length === 1, feeds().length);

  // ── Publicar ahora ──
  const quick = draft({ body: "Hoy abrimos hasta las 7 de la noche.", link: "https://ejemplo.mx/visitanos" });
  const twice = await Promise.all([owner.api("/api/publicaciones", "POST", quick), owner.api("/api/publicaciones", "POST", quick)]);
  const now = await settled(twice[0].id);
  check("la misma petición dos veces crea y publica una sola", twice[0].id === twice[1].id && now.state === "publicada" && feeds().filter((call) => call.body.message === quick.body).length === 1, now);
  check("sin fotos, el enlace va con su vista previa", feeds().at(-1).body.link === quick.link && !feeds().at(-1).body.attached_media);
  check("lo publicado no se edita desde aquí", (await owner.call(`/api/publicaciones/${now.id}`, "PATCH", draft())).status === 409);
  check("Instagram sin foto se rechaza con su motivo", /al menos una foto/.test((await owner.call("/api/publicaciones", "POST", draft({ instagram: true }))).json.error.message));

  // ── Fallas de Meta ──
  faults.feed = "cut-after";
  const cutId = await create({ body: `Corte ${run}` });
  const cut = await settled(cutId);
  await wait(1_000);
  check("si se corta al publicar no la repite sola y pide revisar", cut.state === "error" && /Revisa tu página/.test(cut.channels.facebook.error) && feeds().filter((call) => call.body.message === `Corte ${run}`).length === 1, cut.channels.facebook);
  const { file } = await owner.api("/api/publicaciones/fotos", "POST", undefined, { file: { name: "a.png", mimeType: "image/png", buffer: await house("#8ec5e8", "#fff", 800, 600) } });
  faults.media_publish = "cut-after";
  const igId = await create({ body: `Instagram ${run}`, photos: [{ file }], facebook: false, instagram: true });
  const ig = await until(() => find(igId), (post) => post.state === "publicada" || post.state === "error", 90_000);
  check("si Instagram se corta después de publicar, lo comprueba y no repite", ig.state === "publicada" && [...containers.values()].filter((item) => item.caption === `Instagram ${run}`).length === 1, ig);
  faults.photos = "down";
  const { file: other } = await owner.api("/api/publicaciones/fotos", "POST", undefined, { file: { name: "a.png", mimeType: "image/png", buffer: await house("#9fb7d9", "#fff", 800, 600) } });
  const busyId = await create({ body: `Ocupado ${run}`, photos: [{ file: other }] });
  check("si Meta está ocupado antes de publicar, reintenta solo", (await until(() => find(busyId), (post) => post.state === "publicada", 60_000)).state === "publicada" && feeds().filter((call) => call.body.message === `Ocupado ${run}`).length === 1);
  faults.feed = "denied";
  const deniedId = await create({ body: `Sin permiso ${run}` });
  const denied = await settled(deniedId);
  check("sin permiso dice cuál falta", /pages_manage_posts/.test(denied.channels.facebook.error ?? ""), denied.channels.facebook);
  await page.reload();
  const deniedCard = page.locator(`[data-social-post="${deniedId}"]`);
  await deniedCard.getByRole("button", { name: "Reintentar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Reintentar" }).click();
  check("reintentar la publica", (await until(() => find(deniedId), (post) => post.state === "publicada")).state === "publicada");
  const [notice] = await until(() => sql`select n.title from notification n where n.organization_id = ${org} and n.subject_id = ${cutId}`, (rows) => rows.length > 0);
  check("una falla avisa en la campana", /No salió la publicación/.test(notice?.title ?? ""), notice);

  // ── Reels e historias ──
  {
  const folder = mkdtempSync(join(tmpdir(), "ads-"));
  const film = (name, size, seconds, extra = []) => {
    const out = join(folder, name);
    execFileSync(process.env.FFMPEG ?? "ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc2=size=${size}:rate=10:duration=${seconds}`, "-c:v", "libvpx-vp9", "-b:v", "400k", "-deadline", "realtime", "-cpu-used", "8", ...extra, out]);
    return out;
  };
  const vertical = film("reel.mp4", "540x960", 5);
  const flat = film("horizontal.mp4", "960x540", 5);
  const short = film("corto.mp4", "540x960", 1);
  await page.reload();
  await page.getByRole("button", { name: "Crear publicación" }).click();
  await dialog.locator('[data-social-kind="reel"]').click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/6-que-publicar.png` });
  await dialog.locator("[data-social-free]").click();
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  check("un reel sin video no avanza", await shown(dialog.getByText("Sube el video del reel.")));
  await dialog.getByLabel("Subir video").setInputFiles(flat);
  check("un video horizontal se explica antes de subirlo", await shown(dialog.getByText("El video debe ser vertical")));
  await dialog.getByLabel("Subir video").setInputFiles(short);
  check("y uno muy corto también", await shown(dialog.getByText("al menos 3 segundos")));
  await dialog.getByLabel("Subir video").setInputFiles(vertical);
  check("el video vertical se sube y se puede ver", await shown(dialog.getByLabel("Video elegido")) && await until(() => dialog.getByLabel("Video elegido").evaluate((node) => node.videoHeight), (height) => height === 960) === 960);
  await dialog.locator("[data-social-body]").fill(`Recorrido ${run}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/7-reel.png` });
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await dialog.getByLabel("Qué hacer").selectOption("publicar");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/8-reel-revisar.png` });
  await dialog.getByRole("button", { name: "Publicar ahora" }).click();
  const reel = await until(async () => (await board()).posts.find((post) => post.body === `Recorrido ${run}`), (post) => post?.state === "publicada", 90_000);
  const sent = [...moments.values()].find((item) => item.description === `Recorrido ${run}`);
  const igReel = [...containers.values()].find((item) => item.media_type === "REELS");
  check("el reel sale una vez en Facebook, con su enlace", reel?.kind === "reel" && reel.state === "publicada" && sent?.finished === 1 && sent.state === "PUBLISHED" && sent.kind === "video_reels" && /facebook\.com\/reel\//.test(reel.channels.facebook.url ?? ""), { reel, sent });
  check("y en Instagram como reel con su texto", igReel?.published === 1 && igReel.caption === `Recorrido ${run}` && /\.mp4$/.test(igReel.video_url), igReel);
  const film5 = reel.video.file;

  const storyPhoto = (await owner.api("/api/publicaciones/fotos?para=historia", "POST", undefined, { file: { name: "a.png", mimeType: "image/png", buffer: await house("#f0b98d", "#dfe7ea", 1200, 900) } }));
  const storyMeta = await sharp(Buffer.from(await (await fetch(BASE + storyPhoto.url)).arrayBuffer())).metadata();
  check("la foto de una historia queda a pantalla completa", storyMeta.width === 1080 && storyMeta.height === 1920, storyMeta);
  if (SHOTS) await sharp(Buffer.from(await (await fetch(BASE + storyPhoto.url)).arrayBuffer())).resize(360).toFile(`${SHOTS}/9-historia.png`);
  const storyId = await create({ kind: "story", body: "", photos: [{ file: storyPhoto.file }], instagram: true });
  const story = await until(() => find(storyId), (post) => post.state === "publicada" || post.state === "error", 90_000);
  check("la historia de foto sale en los dos", story.state === "publicada" && stories.length === 1 && stories[0].photo.height === 1920 && [...containers.values()].some((item) => item.media_type === "STORIES" && item.image_url && item.published === 1), story.channels);

  const videoOf = async () => (await owner.context.request.post(`${BASE}/api/publicaciones/video`, { headers: { origin: BASE, "content-type": "video/mp4" }, data: readFileSync(vertical) })).json();
  const laterFile = (await videoOf()).file;
  const plannedReel = await create({ kind: "reel", video: laterFile, body: `Programado ${run}`, ...soon(3) });
  await wait(6_000);
  check("un reel programado espera su hora en el CRM", (await find(plannedReel)).state === "programada" && ![...moments.values()].some((item) => item.description === `Programado ${run}`));
  const answer = await owner.api(`/api/publicaciones/${plannedReel}/cancelar`, "POST").then(() => find(plannedReel));
  check("cancelarlo lo deja en borrador con su video", answer.state === "borrador" && answer.video.file === laterFile, answer);
  const start = moments.size;
  const cutReel = await (async () => {
    const { file: name } = await videoOf();
    // Se corta justo al publicar: Meta sí lo recibió.
    const armed = setInterval(() => { if (moments.size > start && [...moments.values()].at(-1).file) { faults.video_reels = "cut-after"; clearInterval(armed); } }, 1);
    return create({ kind: "reel", video: name, body: `Corte de reel ${run}` });
  })();
  const recovered = await until(() => find(cutReel), (post) => post.state === "publicada" || post.state === "error", 90_000);
  check("si se corta al publicar el reel, lo confirma sin repetirlo", recovered.state === "publicada" && [...moments.values()].filter((item) => item.description === `Corte de reel ${run}`).length === 1, recovered.channels.facebook);
  const badReel = await create({ kind: "reel", video: (await videoOf()).file, body: `Video sin calidad ${run}` });
  check("si Facebook rechaza el video, dice por qué", /Resolution too low/.test((await until(() => find(badReel), (post) => post.state === "error", 60_000)).channels.facebook.error ?? ""));
  const big = Buffer.concat([readFileSync(vertical), atom("free", Buffer.alloc(30 * 1024 * 1024))]);
  const bigAnswer = await owner.context.request.post(`${BASE}/api/publicaciones/video`, { headers: { origin: BASE, "content-type": "video/mp4" }, data: big, timeout: 120_000 });
  const bigFile = await bigAnswer.json();
  const bigHead = await fetch(BASE + bigFile.url, { headers: { range: "bytes=0-1" } });
  check("un video de 30 MB llega completo", bigAnswer.status() === 201 && bigHead.headers.get("content-range") === `bytes 0-1/${big.length}`, [bigAnswer.status(), bigHead.headers.get("content-range"), big.length]);
  check("un archivo que no es video se rechaza", (await owner.context.request.post(`${BASE}/api/publicaciones/video`, { headers: { origin: BASE, "content-type": "video/mp4" }, data: Buffer.from("<html>esto no es un video</html>") })).status() === 422);
  check("sin sesión no se suben videos", (await (await browser.newContext()).request.post(`${BASE}/api/publicaciones/video`, { headers: { origin: BASE, "content-type": "video/mp4" }, data: readFileSync(vertical) })).status() === 401);
  await page.reload();
  check("la lista dice qué es cada cosa", await shown(page.locator(`[data-social-post="${storyId}"] [data-kind="story"]`)) && await page.locator('[data-kind="reel"]').count() >= 3);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/10-lista.png`, fullPage: true });
  await page.locator('[data-ads-view="anuncios"]').click();
  check("los anuncios de paga se ven en el mismo módulo", await shown(page.locator("[data-ads-panel]")) && /adsmanager/.test(await page.getByRole("link", { name: "Crear o pagar en Meta" }).getAttribute("href")));
  await page.waitForLoadState("networkidle").catch(() => undefined);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/11-anuncios.png`, fullPage: true });
  await page.locator('[data-ads-view="contenido"]').click();
  for (const id of [plannedReel, badReel, cutReel, storyId, reel.id]) await owner.api(`/api/publicaciones/${id}`, "DELETE");
  check("al eliminar se borra también su video", (await fetch(`${BASE}${reel.video.url}`)).status === 404, film5);
  }

  // ── Cambiar y cancelar lo programado ──
  const planId = await create({ body: `Plan ${run}`, ...soon(48) });
  await until(() => find(planId), (post) => post.channels.facebook.status === "scheduled");
  const held = () => [...posts.values()].filter((post) => post.is_published === false);
  await owner.api(`/api/publicaciones/${planId}`, "PATCH", draft({ body: `Plan cambiado ${run}`, ...soon(50) }));
  await until(() => find(planId), (post) => post.channels.facebook.status === "scheduled");
  check("cambiar una programada deja solo la nueva en Facebook", held().length === 1 && held()[0].message === `Plan cambiado ${run}`, held());
  faults.delete = "down";
  const stuck = await owner.call(`/api/publicaciones/${planId}/cancelar`, "POST");
  check("si Meta no confirma la cancelación, sigue programada y lo dice", stuck.status === 502 && /Sigue programada/.test(stuck.json.error.message) && (await find(planId)).channels.facebook.status === "scheduled", stuck);
  check("con algo programado no se desconecta la página", (await owner.call("/api/settings/social", "DELETE")).status === 409);
  await page.reload();
  const planCard = page.locator(`[data-social-post="${planId}"]`);
  await planCard.getByRole("button", { name: "Cancelar envío" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar programación" }).click();
  check("cancelar la quita de Facebook y la deja en borrador", (await until(() => find(planId), (post) => post.state === "borrador")).state === "borrador" && held().length === 0, held());

  // Programada en Facebook y borrada allá a mano.
  const goneId = await create({ body: `Borrada ${run}`, ...soon(5) });
  await until(() => find(goneId), (post) => post.channels.facebook.status === "scheduled");
  for (const [id, post] of posts) if (post.message === `Borrada ${run}`) posts.delete(id);
  await sql`update social_post set scheduled_at = (now() at time zone 'UTC') - interval '3 minutes', facebook_try_at = (now() at time zone 'UTC') where id = ${goneId}`;
  // El CRM estuvo apagado a la hora de Instagram.
  const lateId = await create({ body: `Tarde ${run}`, photos: [{ file: other }], facebook: false, instagram: true, ...soon(5) });
  await sql`update social_post set scheduled_at = (now() at time zone 'UTC') - interval '2 hours', instagram_try_at = (now() at time zone 'UTC') where id = ${lateId}`;
  // Se cayó el proceso a la mitad de mandarla.
  const [{ id: halfId }] = await sql`insert into social_post (id, organization_id, request_key, body, facebook_status, facebook_try_at) values (${`spo_${run}half`}, ${org}, ${key()}, 'A medias', 'sending', (now() at time zone 'UTC')) returning id`;
  check("si la borraron en Facebook, lo dice", /ya no está en Facebook/.test((await until(() => find(goneId), (post) => post.state === "error")).channels.facebook.error ?? ""));
  check("con más de una hora de retraso no la publica sola", /estuvo detenido/.test((await until(() => find(lateId), (post) => post.state === "error")).channels.instagram.error ?? ""));
  check("una que quedó a medias no se repite a ciegas", /Revisa tu página/.test((await until(() => find(halfId), (post) => post.state === "error")).channels.facebook.error ?? "") && !feeds().some((call) => call.body.message === "A medias"));

  await sql`update social_post set facebook_status = 'failed', facebook_post_id = '555_1', facebook_error = 'x' where id = ${halfId}`;
  check("una que ya existe en Facebook sin confirmar no se cambia: saldría otra", (await owner.call(`/api/publicaciones/${halfId}`, "PATCH", draft())).status === 409);

  // ── Permisos ──
  const marta = await person({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await marta.api("/api/auth/sign-in/email", "POST", { email: email("marta"), password: PASSWORD });
  check("un asesor no publica ni programa", (await marta.call("/api/publicaciones", "POST", draft())).status === 403 && (await marta.call("/api/publicaciones", "POST", draft(soon(5)))).status === 403);
  const { id: martaDraft } = await marta.api("/api/publicaciones", "POST", draft({ body: "Propuesta de Marta para el fin de semana", action: "borrador" }));
  check("sí prepara borradores y administración los ve", (await find(martaDraft))?.state === "borrador");
  check("no ve ni toca los borradores ajenos", !(await find(planId, marta)) && (await marta.call(`/api/publicaciones/${planId}`, "PATCH", draft({ action: "borrador" }))).status === 404 && (await marta.call(`/api/publicaciones/${planId}`, "DELETE")).status === 404);
  check("no cambia la conexión", (await marta.call("/api/settings/social")).status === 403 && (await marta.call("/api/settings/social", "DELETE")).status === 403);
  const stranger = await person();
  await stranger.api("/api/auth/sign-up/email", "POST", { email: email("otra"), password: PASSWORD, name: "Otra" });
  await stranger.api("/api/auth/organization", "POST", { name: `Ajena ${run}` });
  const foreign = await board(stranger);
  check("otra empresa no ve nada", foreign.posts.length === 0 && foreign.connection === null && (await stranger.call(`/api/publicaciones/${planId}`, "DELETE")).status === 404);
  check("ni usa fotos de otra empresa", (await stranger.call("/api/publicaciones", "POST", draft({ action: "borrador", photos: [{ file: other }] }))).status === 422);
  check("un archivo que no es foto se rechaza", (await owner.call("/api/publicaciones/fotos", "POST", undefined, { file: { name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("<html>") } })).status === 422);
  check("sin sesión no hay lista", (await (await browser.newContext()).request.get(`${BASE}/api/publicaciones`)).status() === 401);

  // ── Pantalla ──
  for (const id of [cutId, goneId, lateId, halfId]) await owner.api(`/api/publicaciones/${id}`, "DELETE");
  check("eliminar en el CRM no borra lo publicado", [...posts.values()].some((post) => post.message === `Corte ${run}`));
  await owner.api(`/api/publicaciones/${planId}`, "DELETE");
  for (const [id, body] of [[igId, "Tres razones para vivir cerca de un parque"], [busyId, "Ya puedes agendar tu visita en línea"], [deniedId, "Consejos para tu primer crédito hipotecario"]]) await sql`update social_post set body = ${body} where id = ${id}`;
  const { photos: gallery } = await owner.api(`/api/publicaciones/propiedades/${product.id}`);
  await create({ body: "Casa Jacarandas: recorrido este sábado", productId: product.id, photos: [{ image: gallery[1].image }], instagram: true, ...soon(20) });
  await until(async () => (await board()).posts.filter((post) => post.state === "enviando").length, (total) => total === 0);
  await page.reload();
  await shown(page.locator("[data-social-post]").first());
  await page.waitForLoadState("networkidle").catch(() => undefined);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-ads.png`, fullPage: true });
  await page.locator('[data-social-filter="programada"]').click();
  check("el filtro deja solo las programadas", await page.locator("[data-social-post]").count() === 1);
  await page.locator('[data-social-filter="todas"]').click();
  const phone = await marta.context.newPage();
  phone.on("pageerror", (error) => errors.push(error.message));
  await phone.goto("/publicaciones");
  await phone.getByRole("button", { name: "Crear publicación" }).click();
  const sheet = phone.locator("[data-step-dialog]");
  await sheet.locator("[data-social-free]").click();
  await sheet.getByRole("button", { name: "Siguiente" }).click();
  await sheet.getByRole("button", { name: "Siguiente" }).click();
  check("en el celular dice qué falta", await shown(sheet.getByText("Escribe un texto o elige una foto o un video.")));
  await sheet.locator("[data-social-body]").fill("Departamento con terraza");
  await sheet.getByRole("button", { name: "Siguiente" }).click();
  check("el asesor solo guarda borrador", await shown(sheet.getByRole("button", { name: "Guardar borrador" })) && await sheet.getByText("Publicar ahora").count() === 0);
  await sheet.getByRole("button", { name: "Guardar borrador" }).click();
  check("y lo ve en su lista", await shown(phone.locator("[data-social-post]", { hasText: "Departamento con terraza" })));
  check("en el celular nada se mueve de lado", await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const mobile = await person({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await mobile.api("/api/auth/sign-in/email", "POST", { email: email("duena"), password: PASSWORD });
  const small = await mobile.context.newPage();
  await small.goto("/publicaciones");
  await shown(small.locator("[data-social-post]").first());
  check("tampoco con toda la lista", await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll("[data-social-post]")].every((item) => item.getBoundingClientRect().right <= innerWidth)));
  if (SHOTS) {
    await small.waitForLoadState("networkidle").catch(() => undefined);
    await small.screenshot({ path: `${SHOTS}/4-celular.png` });
    await small.locator("[data-social-post]").first().scrollIntoViewIfNeeded();
    await small.screenshot({ path: `${SHOTS}/5-celular-lista.png` });
  }

  // ── Plantillas: se escriben en Ajustes y se llenan con la propiedad ──
  await page.goto("/settings/marketing");
  const cards = page.getByRole("region", { name: "Plantillas de publicación" });
  await cards.getByRole("button", { name: "Agregar plantilla" }).click({ timeout: 30_000 });
  await cards.getByLabel("Nombre").fill("Estreno");
  await cards.getByLabel("Texto").fill("¡Conócela!\nCódigo: {codigo}\n");
  await cards.getByRole("button", { name: "Precio" }).click();
  if (SHOTS) await cards.screenshot({ path: `${SHOTS}/6-plantillas.png` });
  await cards.getByRole("button", { name: "Guardar plantilla" }).click();
  check("la plantilla queda guardada", await shown(cards.getByRole("button", { name: "Editar Estreno" })));
  const templates = "/api/publicaciones/plantillas";
  const bad = { templates: [{ id: "p123", name: "Mala", body: "{propietario}" }] };
  check("no admite datos privados de la ficha", (await owner.call(templates, "PUT", bad)).status === 422);
  check("un asesor la usa pero no la cambia; otra empresa no la ve", (await marta.api(templates)).templates.length === 1 && (await marta.call(templates, "PUT", { templates: [] })).status === 403 && (await stranger.api(templates)).templates.length === 0);
  await page.goto("/publicaciones");
  await page.getByRole("button", { name: "Crear publicación" }).click();
  await dialog.locator(`[data-social-product="${product.id}"]`).click();
  await until(async () => { await dialog.getByRole("button", { name: "Siguiente" }).click(); return dialog.getByRole("heading", { name: "Fotos o video y texto" }).isVisible(); }, Boolean, 10_000);
  await dialog.getByLabel("Plantilla").selectOption({ label: "Estreno" });
  const filled = await until(() => dialog.locator("[data-social-body]").inputValue(), (value) => value.startsWith("¡Conócela!"), 5_000);
  check("se llena con los datos de la propiedad", /^¡Conócela!\nCódigo: \S+\n.*4,850,000/.test(filled) && !filled.includes("{"), filled);
  await dialog.locator("[data-social-body]").fill("Mi propio texto");
  await dialog.getByLabel("Plantilla").selectOption({ label: "Propuesta del CRM" });
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();
  check("no pisa lo escrito sin preguntar", await dialog.locator("[data-social-body]").inputValue() === "Mi propio texto");

  // ── Usar de nuevo ──
  await page.goto("/publicaciones");
  await page.locator(`[data-social-post="${igId}"]`).getByRole("button", { name: "Usar de nuevo" }).click();
  check("abre la copia lista para cambiarla", await shown(dialog.getByRole("heading", { name: "Editar publicación" }).or(dialog.getByText("Editar publicación")).first()));
  const copy = (await board()).posts.find((post) => post.id !== igId && post.body === "Tres razones para vivir cerca de un parque");
  const original = await find(igId);
  check("es un borrador con su propia foto y las mismas redes", copy?.state === "borrador" && copy.photos.length === 1 && copy.photos[0].file !== original.photos[0].file && copy.channels.facebook.status === "off" && copy.channels.instagram.status === "draft", copy);
  const again = { requestKey: key() };
  const reused = await Promise.all([marta.api(`/api/publicaciones/${igId}/reusar`, "POST", again), marta.api(`/api/publicaciones/${igId}/reusar`, "POST", again)]);
  check("un asesor reutiliza lo publicado, una sola vez por toque", reused[0].id === reused[1].id && (await find(reused[0].id, marta))?.canEdit === true);
  const { id: secret } = await owner.api("/api/publicaciones", "POST", draft({ body: "Borrador de la dueña", action: "borrador" }));
  check("no copia borradores ajenos ni de otra empresa", (await marta.call(`/api/publicaciones/${secret}/reusar`, "POST", { requestKey: key() })).status === 404 && (await stranger.call(`/api/publicaciones/${igId}/reusar`, "POST", { requestKey: key() })).status === 404);
  await owner.api(`/api/publicaciones/${igId}`, "DELETE");
  check("borrar la original no deja sin foto a la copia", (await owner.context.request.get(BASE + copy.photos[0].url)).status() === 200);

  // ── Video y texto por red ──
  const send = async (bytes, who = owner) => { const res = await who.context.request.post("/api/publicaciones/video", { headers: { origin: BASE, "content-type": "application/octet-stream" }, data: bytes }); return { status: res.status(), json: await res.json().catch(() => null) }; };
  check("un video de un segundo o un archivo cualquiera se rechazan", (await send(clip(1))).status === 422 && (await send(Buffer.from("esto no es un video"))).status === 422);
  await page.goto("/publicaciones");
  await page.getByRole("button", { name: "Crear publicación" }).click();
  await dialog.locator("[data-social-free]").click();
  await until(async () => { await dialog.getByRole("button", { name: "Siguiente" }).click(); return dialog.getByRole("heading", { name: "Fotos o video y texto" }).isVisible(); }, Boolean, 10_000);
  await dialog.locator('input[aria-label="Subir video"]').setInputFiles({ name: "recorrido.mp4", mimeType: "video/mp4", buffer: clip(8) });
  await dialog.locator("[data-social-video]").waitFor();
  await dialog.locator("[data-social-body]").fill(`Recorrido para Facebook ${run}`);
  await dialog.getByLabel("Escribir otro texto para Instagram").check();
  await dialog.locator("[data-social-instagram-body]").fill(`Recorrido para Instagram ${run}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/7-video.png` });
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await dialog.getByLabel("Qué hacer").selectOption("publicar");
  check("la vista previa enseña el texto de Instagram", await shown(dialog.getByText("En Instagram dirá")));
  await dialog.getByRole("button", { name: "Publicar ahora" }).click();
  const tour = await until(async () => (await board()).posts.find((post) => post.body === `Recorrido para Facebook ${run}`), (post) => post?.state === "publicada" || post?.state === "error", 90_000);
  const reel = [...containers.values()].findLast((item) => item.media_type === "REELS");
  check("el video sale en las dos redes, cada una con su texto", tour?.state === "publicada" && [...videos.values()][0]?.description === `Recorrido para Facebook ${run}` && reel?.caption === `Recorrido para Instagram ${run}` && reel.published === 1 && videos.size === 1, { tour, reel });
  check("guarda el enlace de Facebook completo", /^https:\/\/www\.facebook\.com\/reel\//.test(tour?.channels.facebook.url ?? ""), tour?.channels);
  const part = await fetch(BASE + tour.video.url, { headers: { range: "bytes=0-3" } });
  check("el video se entrega por partes, como pide Safari", part.status === 206 && (await part.arrayBuffer()).byteLength === 4);
  const later = (await send(clip(8))).json;
  check("no se mezclan fotos y video, ni videos de otra empresa", (await owner.call("/api/publicaciones", "POST", draft({ video: later.file, photos: [{ file }] }))).status === 422 && (await stranger.call("/api/publicaciones", "POST", draft({ action: "borrador", video: later.file }))).status === 422);
  const waiting = await create({ body: `Video programado ${run}`, video: later.file, ...soon(5) });
  await wait(1_500);
  check("un video programado lo guarda el CRM y no se adelanta", (await find(waiting)).state === "programada" && videos.size === 1);
  await owner.api(`/api/publicaciones/${waiting}`, "DELETE");
  check("al eliminarlo se borra su archivo", (await fetch(BASE + later.url)).status === 404);

  // ── Dashboard ──
  const after = (await owner.api("/api/dashboard/captacion?period=30d")).posts;
  const listed = (await board()).posts;
  const outOn = (channel) => listed.filter((post) => post.channels[channel].status === "published").length;
  check("el Dashboard cuenta lo que de verdad salió", after.facebook === outOn("facebook") && after.instagram === outOn("instagram") && after.scheduled === listed.filter((post) => post.state === "programada").length, after);
  check("con un filtro que no aplica no inventa cifras", (await owner.api("/api/dashboard/captacion?period=30d&canal=Facebook")).posts === null && (await marta.api("/api/dashboard/captacion?period=30d")).posts.facebook === 0);

  check("la clave nunca sale al navegador ni viaja en la dirección", !JSON.stringify(await board()).includes("token-de") && !seen.some((call) => call.inUrl), [JSON.stringify(await board()).match(/.{80}token-de.{40}/)?.[0], seen.filter((call) => call.inUrl).map((call) => call.path)]);
  check("la pantalla no tuvo errores", errors.length === 0, errors);
} catch (error) {
  failures += 1;
  console.error("FAIL el recorrido se detuvo:", error);
} finally {
  await browser.close();
  graph.close();
  await sql.end();
}
if (failures) {
  console.error(`${failures} comprobación(es) fallaron`);
  process.exit(1);
}
console.log("Todo bien");

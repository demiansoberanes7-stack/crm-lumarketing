/**
 * E2E del reparto de prospectos: el dueño lo enciende en Ajustes, el asesor llena
 * su perfil, una visita sin cuenta pide atención desde una propiedad y el
 * prospecto queda con sus respuestas, su prioridad y su asesor. Incluye repetidos,
 * datos inválidos, permisos entre asesores y entre negocios, y lo que nadie atendió.
 * Guion: tests/e2e/us-reparto-prospectos.md.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true y DATABASE_URL apuntando a
 * la misma base (se usa para adelantar el reloj). SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const local = (url) => ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname);
if (!local(BASE) || !local(process.env.DATABASE_URL)) throw new Error("e2e-reparto solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const digits = String(Date.now()).slice(-6);
const phone = (n) => `664${n}${digits}`;
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const errors = [];
async function session(viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  context.setDefaultTimeout(20_000);
  await context.route("**/api/events*", (route) => route.abort());
  context.on("page", (page) => page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.message}`)));
  const api = async (path, method = "GET", data, multipart) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}), ...(multipart ? { multipart } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  return { context, api };
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};
const emailOf = (name) => `${name.toLowerCase()}-${run}@e2e.test`;
async function business(name) {
  const who = await session();
  must("alta", await who.api("/api/auth/sign-up/email", "POST", { email: emailOf(name), password: PASSWORD, name }));
  must("negocio", await who.api("/api/auth/organization", "POST", { name: `${name} ${run}` }));
  return who;
}
async function advisor(owner, name) {
  must(name, await owner.api("/api/settings/team", "POST", { name, email: emailOf(name), password: PASSWORD, role: "member" }));
  const who = await session();
  must(`entrar ${name}`, await who.api("/api/auth/sign-in/email", "POST", { email: emailOf(name), password: PASSWORD }));
  return who;
}
const shot = async (page, name, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };
/** Las secciones abren y cierran con su encabezado. */
const open = (page, title) => page.getByRole("button", { name: new RegExp(`^${title}`), expanded: false }).click();

await business("Primero");
const owner = await business("Norte");
const other = await business("Sur");
const [ana, beto] = [await advisor(owner, "Ana"), await advisor(owner, "Beto")];
const { members } = must("miembros", await owner.api("/api/members"));
const idOf = (name) => members.find((member) => member.email === emailOf(name)).userId;
const [ANA, BETO] = [idOf("Ana"), idOf("Beto")];
const house = must("propiedad", await owner.api("/api/catalog", "POST", {
  name: "Casa en Playas", tipo: "inmueble", estado: "disponible", description: "Dos plantas.", price: 250_000_000, currency: "MXN",
  caracteristicas: { Operación: "Venta", Subtipo: "Casa", Recámaras: "3", Ciudad: "Tijuana" },
})).product.id;
const landing = must("página", await owner.api("/api/catalog/landing", "PATCH", { enabled: true })).path;
const contactOf = async (tel) => (await sql`select id, name, assigned_user_id as advisor, ficha, source from contact where phone = ${`52${tel}`}`)[0];
const until = async (test, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 250))) { const value = await test(); if (value) return value; }
  return null;
};

// ── Apagado: nada cambia ──
const visit = await session({ width: 390, height: 844 });
const web = await visit.context.newPage();
await web.goto(`${BASE}${landing}/${house}`);
check("apagado no hay botón de asesor", (await web.getByRole("link", { name: "¿Quieres ser atendido por un asesor?" }).count()) === 0);
check("apagado la página responde 404", (await web.goto(`${BASE}${landing}/asesor`)).status() === 404);
const form = (extra = {}) => ({ requestId: crypto.randomUUID(), name: "Persona de prueba", phone: phone(1), consent: true, answers: { operacion: "Comprar", tipo: "Casa", presupuesto: "2500000", zona: "Playas", plazo: "Este mes" }, ...extra });
const ask = (data) => visit.api(`/api/public${landing}/asesor`, "POST", data);
check("apagado no recibe solicitudes", (await ask(form())).status === 404);
check("un asesor no abre ni cambia el reparto", (await ana.api("/api/settings/reparto")).status === 403 && (await ana.api("/api/settings/reparto", "PUT", { config: {}, before: {} })).status === 403);

// ── El asesor llena su perfil una sola vez ──
const mine = await ana.context.newPage();
await mine.goto(`${BASE}/settings/cuenta`);
await mine.getByLabel("Nombre", { exact: true }).fill("Ana Ruiz");
await mine.getByLabel("Puesto").fill("Asesora inmobiliaria");
await mine.getByLabel("WhatsApp").fill("664 555 0101");
await mine.getByLabel("Correo").fill("ana@ejemplo.mx");
await mine.getByLabel("Descripción").fill("Diez años ayudando a familias.");
await mine.getByLabel("Horario de atención").fill("Lunes a sábado de 9 a 6");
await mine.getByRole("button", { name: "Casa", exact: true }).click();
await mine.getByLabel("Zonas que atiendes").fill("Playas de Tijuana");
await mine.getByRole("button", { name: "Agregar", exact: true }).click();
const pixel = Buffer.from(await mine.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 240; const x = c.getContext("2d"); x.fillStyle = "#4a6fa5"; x.fillRect(0, 0, 240, 240); return c.toDataURL("image/jpeg").split(",")[1]; }), "base64");
await mine.getByLabel("Foto de perfil").setInputFiles({ name: "ana.jpg", mimeType: "image/jpeg", buffer: pixel });
await mine.getByRole("img", { name: "Tu foto" }).waitFor();
await mine.getByRole("button", { name: "Guardar perfil" }).click();
await mine.getByText("Perfil guardado.").waitFor();
await shot(mine, "perfil-asesor", true);
const [portal] = await sql`select display_name, whatsapp_number, photo_path, enabled from advisor_portal where user_id = ${ANA}`;
check("el perfil se guarda donde lo leen los volantes y la web", portal.display_name === "Ana Ruiz" && portal.whatsapp_number === "526645550101" && Boolean(portal.photo_path), portal);
check("llenar el perfil no publica su página web", portal.enabled === false);
check("el mismo WhatsApp sale en su enlace del inventario", (await sql`select whatsapp from landing_advisor where user_id = ${ANA}`)[0]?.whatsapp === "526645550101");
must("otro número", await ana.api("/api/catalog/landing/mio", "PATCH", { whatsapp: "6645550199" }));
check("cambiarlo en el enlace también cambia el perfil", (await ana.api("/api/account/perfil-asesor")).json.whatsapp === "526645550199");
const own = (await beto.api("/api/account/perfil-asesor")).json;
check("un asesor no puede mandar el perfil de otro", (await beto.api("/api/account/perfil-asesor", "PUT", { displayName: "Intruso", roleTitle: "", phone: "", whatsapp: "", email: "", bio: "", own: own.own, userId: ANA })).status >= 400
  && (await ana.api("/api/account/perfil-asesor")).json.displayName === "Ana Ruiz");
check("WhatsApp incompleto se rechaza", (await beto.api("/api/account/perfil-asesor", "PUT", { displayName: "Beto", roleTitle: "", phone: "", whatsapp: "123", email: "", bio: "", own: own.own })).status === 422);

// ── El dueño lo enciende desde Ajustes ──
const settings = await owner.context.newPage();
await settings.goto(`${BASE}/settings/reparto`);
await settings.getByRole("checkbox", { name: /Repartir los prospectos nuevos/ }).check();
await settings.getByText("Todavía nadie participa").waitFor();
const people = settings.locator("[data-advisor]");
await people.filter({ has: settings.getByRole("checkbox", { name: "Ana", exact: true }) }).getByRole("checkbox", { name: "Ana", exact: true }).check();
await people.filter({ has: settings.getByRole("checkbox", { name: "Beto", exact: true }) }).getByRole("checkbox", { name: "Beto", exact: true }).check();
await open(settings, "Botón «Quiero que me atiendan»");
await settings.getByRole("checkbox", { name: /Mostrarlo en la página de cada propiedad/ }).check();
const page = settings.locator("section").filter({ has: settings.getByText("Quién sale al público") });
await page.getByRole("checkbox", { name: "Ana", exact: true }).check();
await open(settings, "Prioridad automática");
await settings.getByRole("checkbox", { name: /Poner la prioridad según el plazo/ }).check();
await settings.getByRole("button", { name: "Guardar reparto" }).click();
await settings.getByText("Reparto guardado.").waitFor();
await shot(settings, "reparto-ajustes", true);
const saved = (await owner.api("/api/settings/reparto")).json;
check("queda guardado lo elegido", saved.config.enabled && saved.config.page.enabled && saved.config.advisors[ANA].participates && saved.config.advisors[ANA].visible && !saved.config.advisors[BETO].visible, saved.config);
check("no borra lo que el asesor escribió", saved.config.advisors[ANA].zones[0] === "Playas de Tijuana" && saved.config.advisors[ANA].specialties[0] === "Casa", saved.config.advisors[ANA]);
check("sin historial las medidas dicen que no hay datos", saved.members.every((member) => member.metrics.conversionPct === null && member.metrics.responseMinutes === null), saved.members);
check("otro negocio no ve nada de esto", (await other.api("/api/settings/reparto")).json.config.enabled === false && !(await other.api("/api/settings/reparto")).json.members.some((member) => [ANA, BETO].includes(member.userId)));

// ── Una visita elige a su asesora desde la propiedad ──
await web.goto(`${BASE}${landing}/${house}?utm_campaign=Enero&utm_source=facebook`);
await shot(web, "propiedad-con-boton", true);
await web.getByRole("link", { name: "¿Quieres ser atendido por un asesor?" }).click();
await web.getByRole("heading", { name: "Te atiende un asesor" }).waitFor();
check("solo sale quien administración publicó", (await web.getByRole("radio").count()) === 2 && !(await web.content()).includes("Beto"));
check("lo que no se permitió no sale ni en el código", !(await web.content()).includes("ana@ejemplo.mx") && !(await web.content()).includes(ANA));
await web.getByRole("radio", { name: /Ana Ruiz/ }).check();
await web.getByRole("link", { name: "Escribirle por WhatsApp" }).waitFor();
check("no pregunta recámaras ni crédito de entrada", (await web.getByLabel("¿Cuántas recámaras?").count()) === 0 && (await web.getByLabel("¿Qué crédito usarías?").count()) === 0);
await web.getByRole("button", { name: "Quiero que me atiendan" }).click();
await web.getByText("Falta esta respuesta").first().waitFor();
check("sin datos avisa qué falta y no registra nada", !(await contactOf(phone(2))));
await web.getByLabel("¿Quieres comprar o rentar?").selectOption("Comprar");
await web.getByLabel("¿Qué tipo de propiedad?").selectOption("Casa");
await web.getByLabel("¿Cuántas recámaras?").selectOption("3");
await web.getByLabel("¿Cuál es tu presupuesto?").fill("2500000");
await web.getByLabel("¿En qué zona?").fill("Playas de Tijuana");
await web.getByLabel("¿Cómo piensas pagar?").selectOption("Con crédito");
await web.getByLabel("¿Qué crédito usarías?").selectOption("Infonavit");
await web.getByLabel("¿Para cuándo la necesitas?").selectOption("Este mes");
await web.getByLabel("Nombre").fill("Carla Visitante");
await web.getByLabel("Teléfono o WhatsApp").fill(phone(2));
await web.getByRole("checkbox", { name: /Autorizo a/ }).check();
await shot(web, "formulario-visitante", true);
await web.getByRole("button", { name: "Quiero que me atiendan" }).click();
await web.getByText("Ana Ruiz se pondrá en contacto contigo.").waitFor();
await shot(web, "solicitud-recibida");
const carla = await contactOf(phone(2));
check("queda como prospecto con su asesora elegida", carla?.advisor === ANA && carla.source === "landing", carla);
check("sus respuestas son datos, no solo texto", carla.ficha.operacion === "Comprar" && carla.ficha.tipo_credito === "Infonavit" && carla.ficha.presupuesto === "$2,500,000.00" && carla.ficha.campaña === "Enero" && carla.ficha.propiedad_interes === "Casa en Playas", carla.ficha);
const [lead] = await sql`select priority from lead where contact_id = ${carla.id}`;
check("la prioridad sigue la regla del negocio", lead?.priority === "alta", lead);
const [history] = await sql`select reason, changed_by from contact_assignment_history where contact_id = ${carla.id}`;
check("el historial dice que lo eligió el cliente", history?.reason === "public_choice" && history.changed_by === null, history);
check("guarda su permiso para contactarla", (await sql`select 1 from contact_consent_event where contact_id = ${carla.id} and consent = 'contacto_solicitud'`).length === 1);
check("a la asesora se le avisa", Boolean(await until(async () => (await sql`select 1 from notification where user_id = ${ANA} and contact_id = ${carla.id}`.catch(() => sql`select 1 from app_event where type = 'contact.assigned' and subject_id = ${carla.id}`)).length)));
check("la asesora ve a su prospecto y Beto no", (await ana.api(`/api/contacts/${carla.id}`)).status === 200 && (await beto.api(`/api/contacts/${carla.id}`)).status === 404);

// ── Repetidos, inválidos y robots ──
const twice = form({ phone: phone(3), name: "Doble Envío" });
const [first, second] = [await ask(twice), await ask(twice)];
const doble = await contactOf(phone(3));
check("reintentar el mismo envío no lo repite", first.status === 201 && second.status === 201 && (await sql`select 1 from contact_note where contact_id = ${doble.id}`).length === 1);
check("sin elegir, le toca a quien diga el reparto", [ANA, BETO].includes(doble.advisor), doble);
await ask(form({ phone: phone(2), name: "Otro Nombre", answers: { ...twice.answers, operacion: "Rentar" } }));
const again = await contactOf(phone(2));
check("un teléfono conocido no se duplica, no cambia de asesora ni de datos", (await sql`select 1 from contact where phone = ${`52${phone(2)}`}`).length === 1 && again.advisor === ANA && again.name === "Carla Visitante" && again.ficha.operacion === "Comprar", again);
check("y se avisa que volvió a pedir atención", (await sql`select 1 from app_event where type = 'contact.request' and subject_id = ${again.id}`).length === 1);
check("teléfono inválido, opción inventada y asesor que no existe se rechazan", (await ask(form({ phone: "12" }))).status === 422 && (await ask(form({ answers: { ...twice.answers, operacion: "Regalar" } }))).status === 422 && (await ask(form({ advisor: "ffffffffff" }))).status === 409);
await ask(form({ phone: phone(4), website: "http://robot" }));
check("un robot no crea prospectos", !(await contactOf(phone(4))));

// ── Turnos, tope y disponibilidad ──
await sql`delete from rate_limit_bucket`;
const answers = { operacion: "Rentar", presupuesto: "15000", zona: "Centro", plazo: "Solo estoy viendo" };
await Promise.all([5, 6, 7, 8].map((n) => ask(form({ phone: phone(n), name: `Turno ${n}`, answers }))));
const turns = await Promise.all([5, 6, 7, 8].map((n) => contactOf(phone(n))));
const share = turns.filter((row) => row.advisor === ANA).length;
check("cuatro a la vez se reparten parejo", share === 2 && turns.every((row) => row.advisor), turns.map((row) => row.advisor));
const save = async (change) => { const { config } = (await owner.api("/api/settings/reparto")).json; const before = structuredClone(config.advisors); change(config); return must("guardar", await owner.api("/api/settings/reparto", "PUT", { config, before })); };
const profile = (await ana.api("/api/account/perfil-asesor")).json;
const { photoUrl: _p, visible: _v, participates: _t, publicFields: _f, pageEnabled: _e, ...editable } = profile;
const stale = (await owner.api("/api/settings/reparto")).json.config;
must("Ana sale de vacaciones", await ana.api("/api/account/perfil-asesor", "PUT", { ...editable, own: { ...editable.own, available: false } }));
must("el dueño guarda una pantalla vieja", await owner.api("/api/settings/reparto", "PUT", { config: { ...stale, mode: "rendimiento" }, before: stale.advisors }));
check("guardar una pantalla vieja no le quita su descanso", (await ana.api("/api/account/perfil-asesor")).json.own.available === false);
await web.goto(`${BASE}${landing}/asesor`);
check("quien no está disponible no sale al público", (await web.getByRole("radio").count()) === 0);
await ask(form({ phone: phone(9), name: "Solo Beto" }));
check("de vacaciones no recibe, aunque coincida su zona", (await contactOf(phone(9))).advisor === BETO);
await save((config) => { config.advisors[BETO].capacity = 1; });
const full = `664${"0"}${digits}`;
await ask(form({ phone: full, name: "Sin Lugar" }));
check("con el equipo lleno el prospecto se registra sin asesor", (await contactOf(full))?.advisor === null, await contactOf(full));

// ── Repartir a mano y lo que nadie atendió ──
await save((config) => {
  Object.assign(config, { mode: "equitativo", reassign: { enabled: true, minutes: 15 }, schedule: { days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], start: "00:00", end: "23:59" } });
  config.advisors[BETO].capacity = null;
});
await settings.reload();
await settings.getByRole("button", { name: "Repartir ahora" }).click();
await settings.getByText("Se asignó 1 prospecto.").waitFor();
check("«Repartir ahora» asigna lo pendiente", (await contactOf(full)).advisor === BETO);
must("Ana regresa", await ana.api("/api/account/perfil-asesor", "PUT", editable));
const attended = turns.find((row) => row.advisor === BETO);
const forgotten = await contactOf(phone(9));
const manual = await contactOf(full);
must("a mano", await owner.api(`/api/contacts/${manual.id}`, "PATCH", { assignedUserId: ANA }));
must("a mano", await owner.api(`/api/contacts/${manual.id}`, "PATCH", { assignedUserId: BETO }));
await sql`update contact set assigned_at = assigned_at - interval '40 minutes' where id in ${sql([attended.id, forgotten.id, manual.id])}`;
must("Beto atiende a uno", await beto.api(`/api/contacts/${attended.id}/notes`, "POST", null, { body: "Le llamé" }));
console.log("     esperando la vuelta de reasignación (hasta 2 min)…");
const moved = await until(async () => { const row = await contactOf(phone(9)); return row.advisor === ANA ? row : null; }, 150_000);
check("lo que nadie atendió pasa a otra persona", Boolean(moved), await contactOf(phone(9)));
check("lo atendido y lo asignado a mano se queda", (await sql`select assigned_user_id as advisor from contact where id in ${sql([attended.id, manual.id])}`).every((row) => row.advisor === BETO));
await settings.reload();
await open(settings, "Últimas asignaciones");
await settings.locator("[data-history]").getByText("Sin atención a tiempo").first().waitFor();
await shot(settings, "reparto-historial", true);
const now = (await owner.api("/api/settings/reparto")).json;
const metrics = now.members.find((member) => member.userId === BETO).metrics;
check("las medidas salen de lo registrado", metrics.attendedPct > 0 && metrics.responseMinutes >= 39 && metrics.responseMinutes <= 42, metrics);

// ── Segmentos con lo que contestaron ──
const segment = await owner.api("/api/segments", "POST", { name: "Infonavit", entity: "contacts", match: "all", rules: [{ id: "a", field: "tipoCredito", operator: "contains", value: "Infonavit" }, { id: "b", field: "presupuesto", operator: "gt", value: "2,000,000" }] });
check("el segmento encuentra a quien usa Infonavit y ese presupuesto", segment.json.count === 1 && segment.json.sample[0].id === carla.id, segment.json);
const segments = await owner.context.newPage();
await segments.goto(`${BASE}/segmentos`);
await segments.getByRole("button", { name: "Quieren rentar" }).click();
await segments.getByRole("button", { name: "Calcular" }).click();
await segments.getByText(/de \d+ registros coinciden/).waitFor();
check("un segmento listo se calcula con un toque", (await segments.locator("p.text-3xl").innerText()) === "4", await segments.locator("p.text-3xl").innerText());
await shot(segments, "segmentos", true);

// ── En el teléfono nada se sale de la pantalla ──
const phoneView = await owner.context.newPage();
await phoneView.setViewportSize({ width: 375, height: 812 });
for (const [path, name] of [["/settings/reparto", "reparto-celular"], ["/settings/cuenta", "perfil-celular"]]) {
  await phoneView.goto(BASE + path);
  await phoneView.getByRole("button", { name: /Guardar perfil|Sin cambios por guardar/ }).waitFor();
  check(`${path} cabe en el teléfono`, await phoneView.evaluate(() => [...document.querySelectorAll("[data-distribution] *, [data-profile-form] *")].every((node) => node.getBoundingClientRect().right <= innerWidth + 1 || getComputedStyle(node).position === "absolute")));
  await shot(phoneView, name, true);
}
check("sin errores en pantalla", errors.length === 0, errors);
await sql.end();
await browser.close();
console.log(failures ? `\n${failures} fallas` : "\nTodo en orden");
process.exit(failures ? 1 : 0);

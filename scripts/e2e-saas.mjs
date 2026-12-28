/**
 * Panel SaaS: planes, prueba, límites, pagos a mano, suspensión y permisos.
 * Requiere una base de pruebas (su empresa pasa a operar la instancia) y la app con FUNCIONES_NUEVAS=saas (o todas) y ALLOW_SIGNUP=true.
 */
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS;
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo contra localhost");
let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures++; console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`); };
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => undefined });
const run = Date.now().toString(36);
const PASSWORD = "clave-de-prueba-1";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function session() {
  const jar = new Map();
  return async (path, method = "GET", body) => {
    const res = await fetch(BASE + path, { method, redirect: "manual", headers: { origin: BASE, "content-type": "application/json", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const item of res.headers.getSetCookie()) { const [pair] = item.split(";"); jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)); }
    return { status: res.status, location: res.headers.get("location"), json: await res.json().catch(() => null) };
  };
}
const must = async (promise) => { const res = await promise; if (res.status >= 400) throw new Error(`${res.status} ${JSON.stringify(res.json)}`); return res.json; };
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});

try {
  const boss = session();
  await must(boss("/api/auth/sign-up/email", "POST", { email: `jefa-${run}@e2e.test`, password: PASSWORD, name: "Jefa" }));
  await must(boss("/api/auth/organization", "POST", { name: `Principal ${run}` }));
  // La base puede traer otros recorridos: esta empresa pasa a ser la principal.
  await sql`update organization set created_at = '1999-01-01' where id = (select m.organization_id from member m join "user" u on u.id = m.user_id where u.email = ${`jefa-${run}@e2e.test`})`;
  const S = "/api/settings/saas";
  const overview = () => must(boss(S));

  // ── En el teléfono: crear plan y negocio ──
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", timezoneId: "America/Tijuana", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const signed = await context.request.post("/api/auth/sign-in/email", { data: { email: `jefa-${run}@e2e.test`, password: PASSWORD }, headers: { origin: BASE } });
  if (!signed.ok()) throw new Error(`entrar: ${signed.status()}`);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const shot = (name) => SHOTS && page.screenshot({ path: `${SHOTS}/s-${name}.png` });
  await page.goto("/settings/saas");
  await page.getByRole("heading", { name: "Panel SaaS" }).waitFor();
  await page.getByRole("button", { name: "Planes", exact: true }).tap();
  await page.getByRole("button", { name: "Agregar plan" }).tap();
  await page.getByLabel("Nombre", { exact: true }).fill("Básico");
  await page.getByLabel("Precio", { exact: true }).fill("1200");
  await page.getByLabel("Usuarios", { exact: true }).fill("2");
  await page.getByLabel("Contactos", { exact: true }).fill("2");
  await page.getByLabel("Propiedades y productos").fill("1");
  check("la ventana del plan cabe", await fits());
  await shot("plan");
  await page.getByRole("button", { name: "Guardar plan" }).tap();
  await page.locator("[data-saas-plans]").getByText("$1,200.00").waitFor();
  check("el plan queda con su precio y su prueba", (await page.locator("[data-saas-plans]").innerText()).includes("14 días de prueba"));

  await page.getByRole("button", { name: "Negocios", exact: true }).tap();
  await page.getByRole("button", { name: "Agregar negocio" }).tap();
  await page.getByLabel("Nombre del negocio").fill("Inmobiliaria Prueba");
  await page.getByLabel("Persona responsable").fill("Clara");
  await page.getByLabel("Correo para entrar").fill(`clara-${run}@e2e.test`);
  await page.getByLabel("Contraseña temporal").fill(PASSWORD);
  await page.getByRole("button", { name: "Crear negocio" }).tap();
  await page.getByRole("button", { name: "Listo" }).tap();
  await page.locator("[data-saas-businesses]").getByText("En prueba").waitFor();
  check("el negocio nuevo empieza en prueba", true);
  const home = (await overview()).businesses.find((item) => item.isPrincipal);
  check("el negocio principal no sale en la lista", Boolean(home) && (await page.getByRole("button", { name: `Abrir ${home.name}`, exact: true }).count()) === 0 && (await page.getByRole("button", { name: "Abrir Inmobiliaria Prueba", exact: true }).count()) === 1, home?.name);
  await shot("negocios");

  const state = async () => { const data = await overview(); return data.businesses.find((item) => item.name === "Inmobiliaria Prueba"); };
  const target = await state();
  const B = `${S}/businesses/${target.id}`;
  const principal = (await overview()).businesses.find((item) => item.isPrincipal);

  // ── Permisos ──
  const clara = session();
  await must(clara("/api/auth/sign-in/email", "POST", { email: `clara-${run}@e2e.test`, password: PASSWORD }));
  check("un cliente no ve el panel ni sabe que existe", (await clara(S)).status === 404);
  check("un cliente no cambia su propio plan ni se reactiva", (await clara(B, "PUT", { planId: target.subscription.planId })).status === 404 && (await clara(`${B}/status`, "POST", { suspended: false })).status === 404 && (await clara(`${B}/payments`, "POST", {})).status === 404);
  check("sin sesión, 401", (await session()(S)).status === 401);
  check("el negocio principal no se suspende ni lleva plan", (await boss(`${S}/businesses/${principal.id}/status`, "POST", { suspended: true })).status === 400 && (await boss(`${S}/businesses/${principal.id}`, "PUT", { planId: target.subscription.planId })).status === 400);

  // ── Límites ──
  const contact = (n) => clara("/api/contacts", "POST", { name: `Contacto ${n}`, phone: `52664${String(Date.now()).slice(-5)}${n}${n}` });
  check("caben dos contactos", (await contact(1)).status === 201 && (await contact(2)).status === 201);
  const third = await contact(3);
  check("el tercero se frena con un mensaje claro", third.status === 422 && /Básico permite 2 contactos/.test(third.json.error.message), third);
  const imported = await clara("/api/contacts/import", "POST", { csv: `nombre,telefono\nUno,526641230001\nDos,526641230002`, estado: "prospecto" });
  check("importar tampoco pasa del límite", (await sql`select count(*)::int as n from contact where organization_id = ${target.id}`)[0].n === 2, imported);
  const product = (name) => clara("/api/catalog", "POST", { name, tipo: "producto", price: 100 });
  check("cabe una propiedad y la segunda se frena", (await product("Uno")).status < 300 && (await product("Dos")).status === 422);
  const member = (n) => clara("/api/settings/team", "POST", { name: `Asesor ${n}`, email: `asesor${n}-${run}@e2e.test`, password: PASSWORD, role: "member" });
  check("caben dos usuarios contando al dueño", (await member(1)).status === 201);
  check("el tercer usuario se frena y no deja una cuenta a medias", (await member(2)).status === 422 && (await sql`select count(*)::int as n from "user" where email = ${`asesor2-${run}@e2e.test`}`)[0].n === 0);
  const own = [];
  for (let i = 0; i < 3; i++) own.push((await boss("/api/contacts", "POST", { name: `Propio ${i}`, phone: `5266499${run.length}00${i}${i}` })).status);
  check("a tu negocio no lo frena ningún plan", own.every((status) => status === 201), own);

  // ── Pagos ──
  const { today } = await overview();
  const pay = (body) => boss(`${B}/payments`, "POST", { requestId: `pago-${run}-1`, amountCents: 120000, method: "transferencia", paidOn: today, periods: 1, ...body });
  const [first, twice] = await Promise.all([pay(), pay()]);
  check("tocar dos veces registra un solo pago", first.status === 201 && twice.status === 201 && (await overview()).payments.length === 1, [first, twice]);
  const paid = await state();
  check("con el pago queda al corriente un mes", paid.state === "activo" && paid.subscription.paidUntil === first.json.coversUntil && paid.subscription.paidUntil > today, paid);
  await must(pay({ requestId: `pago-${run}-2`, amountCents: 240000, periods: 2 }));
  const more = await state();
  check("un pago adelantado se suma, no se pierde", more.subscription.paidUntil > paid.subscription.paidUntil);
  const [lastPayment, firstPayment] = (await overview()).payments;
  check("solo se anula el último", (await boss(`${S}/payments/${firstPayment.id}`, "DELETE")).status === 409);
  check("anular regresa la fecha anterior", (await boss(`${S}/payments/${lastPayment.id}`, "DELETE")).status === 200 && (await state()).subscription.paidUntil === paid.subscription.paidUntil);
  check("no se acepta un pago con fecha futura ni en cero", (await pay({ requestId: `pago-${run}-3`, paidOn: "2099-01-01" })).status === 422 && (await pay({ requestId: `pago-${run}-4`, amountCents: 0 })).status === 422);

  // ── Precio acordado ──
  const [plan] = (await overview()).plans;
  await must(boss(`${S}/plans/${plan.id}`, "PUT", { name: plan.name, description: "Para empezar", priceCents: 150000, currency: "MXN", period: "mes", trialDays: 14, active: true, limits: { usuarios: 2, contactos: 5, propiedades: null } }));
  check("subir el precio del plan no mueve el acordado, pero el límite sí cambia", (await state()).subscription.priceCents === 120000 && (await contact(4)).status === 201);
  check("un plan en uso no se elimina", (await boss(`${S}/plans/${plan.id}`, "DELETE")).status === 409);

  // ── Mi plan ──
  const claraContext = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await claraContext.request.post("/api/auth/sign-in/email", { data: { email: `clara-${run}@e2e.test`, password: PASSWORD }, headers: { origin: BASE } });
  const claraPage = await claraContext.newPage();
  await claraPage.goto("/settings/saas");
  await claraPage.getByText(/404|no existe|no encontr/i).first().waitFor();
  check("ni abre la página escribiendo la dirección", !(await claraPage.content()).includes("Los negocios que usan tu CRM"));
  await must(boss(B, "PUT", { planId: plan.id, priceCents: 120000, notes: "NOTA PRIVADA" }));
  await claraPage.goto("/settings/plan");
  await claraPage.locator("[data-own-plan]").waitFor();
  const seen = await claraPage.locator("main").last().innerText();
  check("el cliente ve su plan, su uso y sus pagos", /Plan Básico/.test(seen) && seen.includes("1,200.00") && seen.includes("3 de 5"));
  check("pero no tus notas", !(await claraPage.content()).includes("NOTA PRIVADA"));
  if (SHOTS) await claraPage.screenshot({ path: `${SHOTS}/s-mi-plan.png` });

  // ── Mensajes automáticos listos antes de suspender ──
  const [{ id: person }] = await sql`select id from contact where organization_id = ${target.id} order by created_at limit 1`;
  const chat = `cv_${run}`;
  await sql`insert into conversation (id, organization_id, contact_id) values (${chat}, ${target.id}, ${person})`;
  await must(clara("/api/automation-flows", "PUT", { id: `flujo-${run}`, name: "Nota al saludar", enabled: true,
    nodes: [
      { id: "t", type: "trigger", subtype: "message_keyword", label: "Saludo", x: 0, y: 0, config: { keywords: ["hola"] } },
      { id: "a", type: "action", subtype: "add_note", label: "Nota", x: 200, y: 0, config: { text: "Nota del flujo" } },
    ], edges: [{ id: "e", from: "t", to: "a" }] }));
  // Un seguimiento que ya toca; se espera a que la cola lo resuelva.
  const followUp = async (id) => {
    await sql`insert into automation_execution (id, organization_id, conversation_id, rule_id, triggered_by, scheduled_at) values (${id}, ${target.id}, ${chat}, 'followup-3d', 'manual', now() at time zone 'utc' - interval '1 minute')`;
    let row;
    for (let i = 0; i < 30; i++) { [row] = await sql`select status, error from automation_execution where id = ${id}`; if (row.error) break; await wait(1000); }
    return row;
  };
  const greet = () => boss("/api/automation-flows/run", "POST", { conversationId: chat, contactId: person, message: "hola" });

  // ── Cada pestaña con lo suyo ──
  await page.reload();
  await page.locator("[data-saas-businesses]").waitFor();
  check("Negocios no muestra ingresos ni planes", !(await page.locator("[data-saas]").innerText()).includes("Ingreso al mes") && await page.getByRole("button", { name: "Agregar plan" }).count() === 0);
  await page.getByRole("button", { name: "Planes", exact: true }).tap();
  check("cada plan lleva debajo sus negocios", await page.locator("[data-saas-plans]").getByRole("button", { name: "Abrir Inmobiliaria Prueba" }).count() === 1 && await page.getByRole("button", { name: "Agregar negocio" }).count() === 0);
  await shot("planes");
  await page.getByRole("button", { name: "Pagos", exact: true }).tap();
  const paidList = await page.locator("[data-saas-payments]").innerText();
  check("cada negocio lleva debajo sus pagos", paidList.includes("Inmobiliaria Prueba") && paidList.includes("$1,200.00") && paidList.includes("Anulado") && await fits(), paidList);
  await shot("pagos");
  await page.getByRole("button", { name: "Registrar pago de Inmobiliaria Prueba" }).tap();
  check("registrar pago abre directo el formulario", await page.getByLabel("Meses que paga").isVisible());
  await page.getByRole("button", { name: "Cancelar", exact: true }).tap();

  // ── Los negocios se manejan aquí y no en Equipo y permisos ──
  await page.goto("/settings/roles");
  await page.locator('[data-module="roles-y-permisos"]').waitFor();
  check("Equipo y permisos ya no crea negocios", !(await page.locator('[data-module="roles-y-permisos"]').innerText()).includes("Negocios de la instancia"));
  await page.goto("/settings/saas");
  await page.getByRole("button", { name: "Abrir Inmobiliaria Prueba" }).tap();
  await page.getByRole("button", { name: "Contraseñas y eliminar" }).tap();
  await page.getByLabel("Nueva contraseña").fill("clave-nueva-77");
  await page.getByRole("button", { name: "Cambiar contraseña" }).tap();
  await page.getByText("Contraseña actualizada").waitFor();
  check("cambia la contraseña de una cuenta y cierra su sesión", (await clara("/api/contacts")).status === 401);
  check("eliminar exige escribir el nombre", await page.getByRole("button", { name: "Eliminar negocio permanentemente" }).isDisabled());
  await shot("cuentas");
  await must(clara("/api/auth/sign-in/email", "POST", { email: `clara-${run}@e2e.test`, password: "clave-nueva-77" }));
  await claraContext.request.post("/api/auth/sign-in/email", { data: { email: `clara-${run}@e2e.test`, password: "clave-nueva-77" }, headers: { origin: BASE } });

  // ── Suspender ──
  await page.reload();
  await page.getByRole("button", { name: "Abrir Inmobiliaria Prueba" }).tap();
  await page.getByRole("button", { name: "Suspender", exact: true }).waitFor();
  check("la ficha del negocio cabe", await fits());
  await shot("ficha");
  await page.getByRole("button", { name: "Registrar pago" }).tap();
  await page.getByLabel("Meses que paga").fill("3");
  check("el monto se calcula solo", (await page.getByLabel(/^Monto/).inputValue()).startsWith("3,600"), await page.getByLabel(/^Monto/).inputValue());
  await page.getByLabel("Meses que paga").scrollIntoViewIfNeeded();
  await shot("pago");
  await page.getByRole("button", { name: "Cancelar", exact: true }).tap();
  await page.getByRole("button", { name: "Suspender", exact: true }).tap();
  await page.getByRole("button", { name: "Suspender", exact: true }).last().tap();
  await page.getByText("Negocio suspendido").waitFor();
  const blocked = await clara("/api/contacts");
  check("suspendido: su equipo ya no lee nada", blocked.status === 403 && blocked.json.error.code === "suspended" && (await clara("/api/catalog")).status === 403, blocked);
  check("ni el canal en vivo", [401, 403].includes((await clara("/api/events")).status));
  await claraPage.goto("/inbox");
  await claraPage.getByText("Este negocio está suspendido").waitFor();
  check("ve una pantalla que lo explica", claraPage.url().endsWith("/suspendido"));
  if (SHOTS) await claraPage.screenshot({ path: `${SHOTS}/s-suspendido.png` });
  check("quien opera la instancia sí puede entrar a revisarlo", (await boss("/api/settings/organizations", "POST", { organizationId: target.id })).status === 200 && (await boss("/api/contacts")).status === 200);
  const quiet = await greet();
  check("suspendido: sus flujos automáticos no corren", quiet.status === 200 && quiet.json.executed === 0, quiet);
  const stopped = await followUp(`ae_${run}_1`);
  check("ni salen sus seguimientos, y queda dicho por qué", stopped.status === "cancelled" && stopped.error === "El negocio está suspendido", stopped);
  await must(boss("/api/settings/organizations", "POST", { organizationId: null }));
  check("tu negocio sigue trabajando", (await boss("/api/contacts")).status === 200);
  check("no se borró nada", (await sql`select count(*)::int as n from contact where organization_id = ${target.id}`)[0].n === 3);

  await must(boss(`${B}/status`, "POST", { suspended: false }));
  check("reactivar abre de inmediato y conserva su fecha", (await clara("/api/contacts")).status === 200 && (await state()).subscription.paidUntil === paid.subscription.paidUntil);
  const again = await clara("/api/automation-flows/run", "POST", { conversationId: chat, contactId: person, message: "hola" });
  check("reactivado, sus flujos vuelven a correr", again.status === 200 && again.json.executed === 1, again);
  // Sin WhatsApp conectado el envío falla, pero la cola ya lo intenta.
  const resumed = await followUp(`ae_${run}_2`);
  check("y sus seguimientos se vuelven a intentar", Boolean(resumed.error) && resumed.status !== "cancelled", resumed);
  await claraPage.goto("/suspendido");
  await claraPage.waitForURL(/\/inicio/);
  await must(boss(`${B}/status`, "POST", { suspended: true }));
  await must(pay({ requestId: `pago-${run}-5` }));
  check("registrar un pago también reactiva", (await clara("/api/contacts")).status === 200 && (await state()).state === "activo");

  // ── Avisos y rastro ──
  await sql`update alert_rule set created_at = now() at time zone 'utc' - interval '2 days'`;
  await sql`update saas_subscription set paid_until = (${today}::date + 1) where organization_id = ${target.id}`;
  let titles = [];
  for (let i = 0; i < 50; i++) { titles = (await must(boss("/api/notifications?limit=50"))).notifications.map((item) => item.title); if (titles.some((title) => title.startsWith("Está por vencer"))) break; await wait(3000); }
  check("avisa que un negocio está por vencer", titles.includes("Está por vencer: Inmobiliaria Prueba"), titles);
  await sql`update saas_subscription set paid_until = (${today}::date - 1) where organization_id = ${target.id}`;
  for (let i = 0; i < 50; i++) { titles = (await must(boss("/api/notifications?limit=50"))).notifications.map((item) => item.title); if (titles.some((title) => title.startsWith("Venció"))) break; await wait(3000); }
  check("y que venció, sin suspenderlo solo", titles.includes("Venció: Inmobiliaria Prueba") && (await state()).state === "vencido" && (await clara("/api/contacts")).status === 200, titles);
  check("el cliente no recibe esos avisos", !(await must(clara("/api/notifications?limit=50"))).notifications.some((item) => /venc/i.test(item.title)));
  const actions = (await sql`select distinct action from instance_admin_audit where action like 'saas.%'`).map((row) => row.action).sort();
  check("cada cambio deja rastro", ["saas.payment.create", "saas.payment.void", "saas.plan.assign", "saas.plan.create", "saas.plan.update", "saas.reactivate", "saas.suspend"].every((action) => actions.includes(action)), actions);

  await must(boss("/api/settings/clients", "DELETE", { organizationId: target.id, confirmName: "Inmobiliaria Prueba" }));
  const after = await overview();
  check("al borrar el negocio, sus pagos se quedan en tu historial", after.payments.length === 3 && after.payments.every((item) => item.organizationName === "Inmobiliaria Prueba" && !item.canVoid), after.payments);
  check("sin errores en la pantalla", errors.length === 0, errors);
} catch (error) {
  failures++;
  console.log(`FAIL ${error.stack}`);
  if (SHOTS) for (const [i, context] of browser.contexts().entries()) for (const p of context.pages()) await p.screenshot({ path: `${SHOTS}/s-fallo-${i}.png` }).catch(() => undefined);
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `${failures} fallas` : "Todo bien");
process.exit(failures ? 1 : 0);

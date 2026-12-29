/**
 * E2E del Dashboard por asesor: cada quien ve solo lo suyo (en el servidor, no
 * solo en pantalla), administración ve todo y filtra por persona, y las
 * gráficas se dibujan con color tanto en escritorio como en el celular.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true y AGENDA=on, y este
 * guion con el mismo DATABASE_URL: siembra historia de semanas pasadas.
 */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import postgres from "postgres";
import { sinAccesosRapidos } from "./lib/accesos-rapidos.mjs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
for (const url of [BASE, process.env.DATABASE_URL]) {
  if (!["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname)) {
    throw new Error("e2e-dashboard-asesor solo puede ejecutarse contra localhost");
  }
}

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const same = (a, b) => { try { assert.deepEqual(a, b); return true; } catch { return false; } };

const PASSWORD = "password-e2e-123";
const run = Date.now().toString(36);
const emailOf = (name) => `${name}-${run}@e2e.test`;

function browserSession() {
  const jar = new Map();
  const call = async (path, method = "GET", data) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { origin: BASE, "content-type": "application/json", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    for (const item of res.headers.getSetCookie()) {
      const [pair] = item.split(";");
      jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  call.jar = jar;
  return call;
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};

const owner = browserSession();
must("alta", await owner("/api/auth/sign-up/email", "POST", { email: emailOf("duena"), password: PASSWORD, name: "Dueña" }));
must("negocio", await owner("/api/auth/organization", "POST", { name: `Dashboard ${run}` }));
for (const [name, email, role] of [["María Núñez", "maria", "member"], ["Pedro Ruiz", "pedro", "member"], ["Admin", "admin", "admin"]]) {
  must(name, await owner("/api/settings/team", "POST", { name, email: emailOf(email), password: PASSWORD, role }));
}
const members = must("miembros", await owner("/api/members")).members;
const userId = (name) => members.find((member) => member.email === emailOf(name)).userId;
const [maria, admin] = [browserSession(), browserSession()];
must("maria", await maria("/api/auth/sign-in/email", "POST", { email: emailOf("maria"), password: PASSWORD }));
must("admin", await admin("/api/auth/sign-in/email", "POST", { email: emailOf("admin"), password: PASSWORD }));

// ── Datos: María 6 leads, Pedro 4 y 2 sin asignar, con historia de 25 días ──
const db = postgres(process.env.DATABASE_URL, { onnotice: () => {} });
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const [{ organization_id: org }] = await db`select organization_id from member where user_id = ${userId("duena")}`;
const stages = await db`select id, name, kind from pipeline_stage where organization_id = ${org} and pipeline = 'prospectos' order by position`;
const won = stages.find((stage) => stage.kind === "won");
const open = stages.filter((stage) => stage.kind === "open" || stage.kind === "qualified");
const people = [["maria", 6], ["pedro", 4], [null, 2]];
let n = 0;
await db.begin(async (tx) => {
  for (const [who, total] of people) {
    const uid = who ? userId(who) : null;
    for (let i = 0; i < total; i += 1) {
      const id = `${run}-${n}`;
      n += 1;
      const start = 25 - n * 1.7;
      await tx`insert into contact ${tx({ id: `ct-${id}`, organization_id: org, wa_identity: `52664${run}${n}`, name: `Cliente ${n}`, assigned_user_id: uid, created_at: ago(start), closed_at: i === 0 && who !== null ? ago(start / 3) : null })}`;
      const closes = i === 0 && who !== null;
      const path = [...open.slice(0, 1 + (n % open.length)), ...(closes ? [won] : [])];
      await tx`insert into lead ${tx({ id: `ld-${id}`, organization_id: org, contact_id: `ct-${id}`, stage_id: path.at(-1).id, created_at: ago(start) })}`;
      for (const [step, stage] of path.entries()) {
        await tx`insert into lead_stage_event ${tx({ id: `ev-${id}-${step}`, organization_id: org, lead_id: `ld-${id}`, contact_id: `ct-${id}`, to_stage_id: stage.id, to_stage_name: stage.name, to_stage_kind: stage.kind, from_stage_name: path[step - 1]?.name ?? null, occurred_at: ago(start * (1 - step / path.length)) })}`;
      }
      await tx`insert into conversation ${tx({ id: `cv-${id}`, organization_id: org, contact_id: `ct-${id}`, unread_count: 1, last_message_at: ago(0.1) })}`;
      for (let k = 0; k < 8; k += 1) {
        await tx`insert into message ${tx({ id: `msg-${id}-${k}`, organization_id: org, conversation_id: `cv-${id}`, direction: k % 2 ? "out" : "in", ai_generated: k % 4 === 3, created_at: ago(Math.max(0.05, start - k * 1.1)) })}`;
      }
      if (uid) {
        await tx`insert into booking ${tx({ id: `bk-${id}`, organization_id: org, contact_id: `ct-${id}`, user_id: uid, scheduled_at: ago(start / 2), duration_minutes: 60, title: `Cita de ${who}`, status: ["realizada", "agendada", "no_show"][i % 3] })}`;
        await tx`insert into charge ${tx({ id: `ch-${id}`, organization_id: org, contact_id: `ct-${id}`, concept: `Saldo ${who} ${i}`, total_amount: 1_500_000, paid_amount: 1_000_000, due_date: ago(10 + i * 25), created_at: ago(start) })}`;
        await tx`insert into payment ${tx({ id: `pg-${id}`, organization_id: org, charge_id: `ch-${id}`, monto: 1_000_000, metodo: i % 2 ? "efectivo" : "transferencia", fecha: ago(start / 3) })}`;
        await tx`insert into project_task ${tx({ id: `tk-${id}`, organization_id: org, title: `Tarea ${who} ${i}`, assignee_id: uid, estado: ["pendiente", "terminado", "no_empezado"][i % 3], priority: ["alta", "media", "baja"][i % 3] })}`;
      }
    }
  }
  for (const [title, days, status] of [["En diez días", 10, "agendada"], ["Mañana", 1, "agendada"], ["Cancelada de hoy", 0.2, "cancelada"], ["En tres días", 3, "agendada"]]) {
    await tx`insert into booking ${tx({ id: `bk-${run}-futura-${days}`, organization_id: org, scheduled_at: ago(-days), duration_minutes: 60, title, status })}`;
  }
  await tx`insert into expense ${tx({ id: `gs-${run}`, organization_id: org, descripcion: "Renta", categoria: "servicios", monto: 2_500_000, metodo: "transferencia", fecha: ago(6) })}`;
  for (let day = 0; day < 20; day += 1) {
    for (const [c, name] of ["Casas en Tijuana con alberca y vista al mar", "Preventa"].entries()) {
      await tx`insert into campaign_insight ${tx({ id: `ci-${run}-${day}-${c}`, organization_id: org, campaign_external_id: `${run}-${c}`, campaign_name: name, date_start: ago(day).slice(0, 10), spend_cents: 20_000 + ((day * 7) % 11) * 4_000, impressions: 1_000 + day * 50, clicks: 30 + ((day * 5) % 17), conversions: day % 4 })}`;
    }
  }
});
await db.end();

// ── Servidor ──
const get = async (call, query = "") => must(`dashboard${query}`, await call(`/api/dashboard?period=30d${query}`));
const ops = async (call, query = "") => must(`ops${query}`, await call(`/api/dashboard/ops?period=30d${query}`));
const [todo, deMaria, dePedro, propio, comoAdmin] = [
  await get(owner), await get(owner, `&asesor=${userId("maria")}`), await get(owner, `&asesor=${userId("pedro")}`), await get(maria), await get(admin),
];
check("la propietaria ve los 12 prospectos", todo.contacts.prospectsNewThisPeriod === 12, todo.contacts);
check("el administrador ve lo mismo que la propietaria", same(comoAdmin.stageStream, todo.stageStream) && comoAdmin.payments.grossIncome === todo.payments.grossIncome);
check("la asesora ve solo sus 6 prospectos", propio.contacts.prospectsNewThisPeriod === 6, propio.contacts);
check("la asesora ve solo sus conversaciones y mensajes sin abrir", propio.inbox.active === 6 && propio.inbox.unreadCount === 6 && todo.inbox.unreadCount === 12, [propio.inbox, todo.inbox]);
check("la asesora ve solo los ingresos de sus clientes", propio.payments.grossIncome === 6_000_000 && todo.payments.grossIncome === 10_000_000, [propio.payments, todo.payments]);
check("la asesora no recibe gastos ni costos del negocio", propio.expenses.total === 0 && todo.expenses.total === 2_500_000 && propio.margin.serviceCostTotal === 0, propio.expenses);
check("la asesora no recibe comparativo ni lista del equipo", propio.byAdvisor.length === 0 && propio.scope.advisors.length === 0 && propio.scope.canFilter === false, propio.scope);
check("ni aparece nada de Pedro en su respuesta", !JSON.stringify(propio).toLowerCase().includes("pedro"));
const sinAlcance = ({ scope: _scope, range: _range, attention: _attention, ...rest }) => rest;
check("filtrar por María da los números de María", same(sinAlcance(deMaria), sinAlcance(propio)));
check("los del filtro suman con los sin asignar el total", deMaria.pipelineSummary.total + dePedro.pipelineSummary.total + 2 === todo.pipelineSummary.total, [deMaria.pipelineSummary, dePedro.pipelineSummary, todo.pipelineSummary]);
const fila = (name) => todo.byAdvisor.find((row) => row.name === name);
check("el comparativo cuadra con cada asesor", fila("María Núñez")?.prospects === 6 && fila("Pedro Ruiz")?.prospects === 4 && fila("Sin asignar")?.prospects === 2 && fila("María Núñez")?.won === 1, todo.byAdvisor);
const ultimo = todo.stageStream.filter((row) => row.bucket === todo.stageStream.at(-1).bucket).reduce((sum, row) => sum + row.count, 0);
check("la montaña termina con los 12 leads de hoy", ultimo === 12, ultimo);
const suma = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
check("la tendencia suma los prospectos del período", suma(todo.leadTrend, "prospects") === 12 && suma(todo.leadTrend, "won") === 2, todo.leadTrend);
const [opsTodo, opsMaria, opsFiltro] = [await ops(owner), await ops(maria), await ops(owner, `&asesor=${userId("maria")}`)];
check("los mensajes por día de la asesora son los suyos", suma(opsMaria.series, "inbound") === 24 && suma(opsTodo.series, "inbound") === 48 && same(opsMaria.series, opsFiltro.series), [suma(opsMaria.series, "inbound"), suma(opsTodo.series, "inbound")]);
check("las citas de la asesora son las suyas", opsMaria.appointments.every((row) => row.title === "Cita de maria"), opsMaria.appointments);
const citas = opsTodo.appointments;
check("las citas empiezan por la próxima más cercana", same(citas.slice(0, 4).map((row) => row.title), ["Mañana", "En tres días", "En diez días", "Cancelada de hoy"]), citas.map((row) => row.title));
const pasadas = citas.slice(4).map((row) => row.scheduledAt);
check("y siguen con las pasadas, de la más reciente a la más antigua", pasadas.length === 4 && same(pasadas, [...pasadas].sort().reverse()), pasadas);
for (const path of ["/api/dashboard", "/api/dashboard/ops"]) {
  check(`${path} niega a la asesora los datos de otro`, (await maria(`${path}?period=30d&asesor=${userId("pedro")}`)).status === 403);
  check(`${path} no acepta a alguien ajeno al negocio`, (await owner(`${path}?period=30d&asesor=otra-persona`)).status === 404);
}
for (const path of ["/api/ads/campaigns", "/api/analytics/dashboard", "/api/dashboard/errors"]) {
  check(`${path} es solo de administración`, (await maria(`${path}?period=30d`)).status === 403 && (await owner(`${path}?period=30d`)).status === 200);
}
for (const period of ["7d", "90d", "1y"]) check(`el período ${period} responde`, (await owner(`/api/dashboard?period=${period}`)).status === 200);

// ── Pantalla ──
const browser = await chromium.launch({
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}),
});
try {
  const visit = async (call, options) => {
    const context = await browser.newContext({ serviceWorkers: "block", locale: "es-MX", ...options });
    await sinAccesosRapidos(context);
    await context.addCookies([...call.jar].map(([name, value]) => ({ name, value: decodeURIComponent(value), url: BASE })));
    const page = await context.newPage();
    await page.goto(`${BASE}/dashboard`, { waitUntil: "load", timeout: 90_000 });
    await page.getByText("Etapas del pipeline", { exact: true }).waitFor({ timeout: 60_000 });
    await page.locator("path.recharts-area-area").first().waitFor({ timeout: 60_000 });
    await page.getByText("Mensajes por día", { exact: true }).waitFor();
    await page.waitForTimeout(1500);
    return page;
  };
  const panel = (page, title) => page.locator("div.rounded-xl", { has: page.getByRole("heading", { name: title, exact: true }) }).last();
  const shot = (page, name) => process.env.E2E_SHOTS && page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` });
  /** Color que el navegador pinta de verdad: `none` o un `url(#…)` roto no cuentan. */
  const fills = (locator) => locator.evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).fill).filter((fill) => fill.startsWith("rgb")));

  for (const [name, options] of [["escritorio", { viewport: { width: 1440, height: 1000 } }], ["celular", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
    const page = await visit(owner, options);
    const areas = panel(page, "Etapas del pipeline").locator("path.recharts-area-area");
    const colors = await fills(areas);
    check(`${name}: cada etapa es una montaña con su color`, colors.length >= 3 && new Set(colors).size === colors.length, colors);
    const overflow = await page.evaluate(() => {
      const scroller = document.querySelector("[data-dashboard-home] .overflow-y-auto");
      return Math.max(document.documentElement.scrollWidth - innerWidth, scroller.scrollWidth - scroller.clientWidth);
    });
    check(`${name}: nada se sale de lado`, overflow <= 1, overflow);
    const ads = panel(page, "Meta Business · Ads").locator("path.recharts-area-area");
    await ads.nth(2).waitFor({ timeout: 30_000 }).catch(() => {});
    check(`${name}: se ven las métricas de anuncios con gráfica`, await ads.count() === 3, await ads.count());
    if (process.env.E2E_SHOTS) {
      for (const [i, title] of ["Movimiento comercial", "Etapas del pipeline", "Meta Business · Ads", "Flujo de caja", "Avance de tareas", "Horas con más mensajes entrantes"].entries()) {
        await panel(page, title).evaluate((node) => node.scrollIntoView({ block: "center" }));
        await shot(page, `${name}-${i + 1}`);
      }
    }
    const filter = page.getByLabel("Ver métricas por asesor");
    if (name === "celular") await page.locator("[data-phone-toggle]:visible").tap();
    await filter.selectOption({ label: "María Núñez" });
    await page.getByText("Asesor: María Núñez").waitFor({ timeout: 30_000 });
    check(`${name}: al filtrar se oculta lo que es del negocio`, await page.getByText("Meta Business · Ads").count() === 0 && await page.getByText("Comparativo por asesor").count() === 0);
    await page.locator("[data-dashboard-home] .overflow-y-auto").evaluate((node) => node.scrollTo(0, 0));
    await page.waitForTimeout(800);
    await shot(page, `${name}-filtro`);
    await filter.selectOption("");
    await page.getByText("Comparativo por asesor").waitFor({ timeout: 30_000 });
    await page.context().close();
  }

  const page = await visit(maria, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  check("la asesora no tiene filtro ni datos del equipo en pantalla", await page.getByLabel("Ver métricas por asesor").count() === 0
    && await page.getByText("Tus métricas").isVisible() && await page.getByText(/Pedro|Gastos por categoría/).count() === 0);
  await shot(page, "asesora");
  check("el enlace a tareas abre una pantalla que existe", (await page.request.get(BASE + await page.getByRole("link", { name: "Ver tareas" }).getAttribute("href"))).status() === 200);
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; document.documentElement.classList.add("dark"); });
  await panel(page, "Etapas del pipeline").evaluate((node) => node.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(300);
  await shot(page, "oscuro");
  const legend = panel(page, "Etapas del pipeline").getByRole("button").first();
  await legend.click();
  check("tocar una etapa la deja sola", await panel(page, "Etapas del pipeline").locator("path.recharts-area-area").count() === 1);
  await panel(page, "Etapas del pipeline").locator(".recharts-wrapper").tap();
  check("tocar la gráfica para leerla no la cambia", await panel(page, "Etapas del pipeline").locator("path.recharts-area-area").count() === 1);
  await panel(page, "Etapas del pipeline").getByRole("heading").tap();
  check("tocar fuera vuelve a mostrar todas", await panel(page, "Etapas del pipeline").locator("path.recharts-area-area").count() > 1);
  await page.route("**/api/dashboard?*", (route) => route.fulfill({ status: 500, body: "{}" }));
  // En el celular los filtros viven detrás de «Opciones».
  await page.getByRole("button", { name: "Opciones" }).click();
  await page.getByRole("button", { name: "7 días" }).click();
  check("si la consulta falla se puede reintentar", await page.getByRole("button", { name: "Reintentar" }).first().waitFor({ timeout: 15_000 }).then(() => true, () => false));
} finally {
  await browser.close();
}

if (failures) {
  console.error(`${failures} comprobación(es) fallaron`);
  process.exit(1);
}
console.log("Todo bien");

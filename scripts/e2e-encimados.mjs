/**
 * En el teléfono ningún texto se corta ni se encima con un botón, y los menús
 * que se abren caben completos. Recorre los módulos con nombres largos y montos
 * grandes. Requiere una base local y ALLOW_SIGNUP=true.
 */
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS;
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo contra localhost");
let failures = 0;
const check = (name, ok, details) => {
  if (!ok) failures++;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok || details === undefined ? "" : ` → ${JSON.stringify(details)}`}`);
};
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => undefined });
const run = Date.now().toString(36);
const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", timezoneId: "America/Tijuana", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await context.route("**/api/events*", (route) => route.abort());
const send = async (path, data, method = "POST") => {
  const res = await context.request.fetch(path, { method, data, headers: { origin: BASE } });
  const body = await res.json().catch(() => null);
  if (!res.ok()) console.log(`  · sin dato de prueba en ${path}: ${res.status()} ${JSON.stringify(body).slice(0, 160)}`);
  return body;
};

/** Textos y botones que se pisan, y textos que se salen de la pantalla o de su caja. */
const scan = () => {
  const width = document.documentElement.clientWidth;
  const root = [...document.querySelectorAll('[role="dialog"]')].at(-1) ?? document.querySelector("main");
  const seen = (node) => {
    const style = getComputedStyle(node);
    return node.checkVisibility({ contentVisibilityAuto: true }) && style.visibility !== "hidden" && Number(style.opacity) > 0.05 && node.getClientRects().length > 0 && !node.closest(".sr-only");
  };
  const clip = (node, box, own = false) => {
    let { left, right, top, bottom } = box;
    for (let up = own ? node : node.parentElement; up && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const edge = up.getBoundingClientRect();
      left = Math.max(left, edge.left); right = Math.min(right, edge.right); top = Math.max(top, edge.top); bottom = Math.min(bottom, edge.bottom);
    }
    return { left, right, top, bottom };
  };
  const slides = (node) => { for (let up = node; up && up !== document.body; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowX) && up.scrollWidth > up.clientWidth + 1) return true; return false; };
  const items = [];
  const cut = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim();
    const owner = node.parentElement;
    if (!text || !owner || owner.closest("option, script, style, svg, .leaflet-container") || !seen(owner)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const raw of range.getClientRects()) {
      if (raw.width < 2 || raw.height < 2) continue;
      const box = clip(owner, raw, true);
      if (box.right - box.left < 2 || box.bottom - box.top < 2) continue;
      items.push({ node: owner, box, text: text.slice(0, 40) });
      const ellipsis = [owner, owner.parentElement].some((el) => el && (getComputedStyle(el).textOverflow === "ellipsis" || getComputedStyle(el).webkitLineClamp !== "none"));
      if (!slides(owner) && !ellipsis && (raw.right > Math.min(width, box.right) + 2 || raw.left < box.left - 2)) cut.push(text.slice(0, 40));
    }
  }
  for (const node of root.querySelectorAll("button, select, input:not([type=hidden]):not([type=file]), a[class*=border]")) {
    if (!seen(node)) continue;
    const box = clip(node, node.getBoundingClientRect());
    if (box.right - box.left > 6 && box.bottom - box.top > 6) items.push({ node, box, text: `[${(node.getAttribute("aria-label") ?? node.textContent ?? node.placeholder ?? "").trim().slice(0, 30)}]`, control: true });
  }
  const over = new Set();
  for (let i = 0; i < items.length; i += 1) for (let j = i + 1; j < items.length; j += 1) {
    const a = items[i], b = items[j];
    if (a.node === b.node || a.node.contains(b.node) || b.node.contains(a.node)) continue;
    const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
    const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
    if (x <= 3 || y <= 5) continue;
    // Una barra fija tapa lo que pasa por debajo: eso no es un encimado.
    const pinned = (el) => { for (let up = el; up && up !== document.body; up = up.parentElement) if (/fixed|sticky/.test(getComputedStyle(up).position)) return up; return null; };
    if (pinned(a.node) !== pinned(b.node)) continue;
    // Un campo invisible encima de su propia etiqueta es a propósito.
    if (a.node.closest("label") && a.node.closest("label") === b.node.closest("label")) continue;
    over.add(`${a.text} × ${b.text}`);
  }
  return { over: [...over].slice(0, 6), cut: [...new Set(cut)].slice(0, 6), wide: document.documentElement.scrollWidth > width + 1 };
};

try {
  const email = `encimados-${run}@e2e.test`;
  await send("/api/auth/sign-up/email", { email, password: "clave-de-prueba-1", name: "María Fernanda Hernández de la Cruz" });
  await send("/api/auth/organization", { name: `Encimados ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from "user" u join member m on m.user_id = u.id where u.email = ${email}`;
  const long = "María Guadalupe Hernández Villaseñor";
  const { contact } = await send("/api/contacts", { name: long, phone: "5216641119901", isCustomer: true });
  await send("/api/contacts", { name: "José Prospecto de Apellido Largo", phone: "5216641119902", isCustomer: false });
  const house = await send("/api/catalog", { tipo: "inmueble", name: "CASA EN VENTA | VILLA DEL SOL 1, TIJUANA", description: "Zona Brisas, agua y luz incluidas", price: 170000000, caracteristicas: { operacion: "Venta", recámaras: "2", baños: "1.5", estacionamiento: "2" } });
  const product = await send("/api/catalog", { tipo: "producto", name: "Paquete de campañas publicitarias con diseño incluido", price: 197200000, stock: 3 });
  await send("/api/quotes", { contactId: contact.id, items: [{ productId: product?.product?.id ?? null, name: "Paquete completo de campañas", quantity: 1, unitPrice: 197200000 }] });
  await send("/api/charges", { contactId: contact.id, monto: 197200000, metodo: "Transferencia", concepto: "Anticipo de la campaña de temporada" });
  await send("/api/expenses", { descripcion: "Renta de la oficina del centro y mantenimiento", categoria: "Renta", metodo: "Transferencia", monto: 123456700, spentAt: new Date().toISOString() });
  await send("/api/suppliers", { name: "Imprenta y diseño del Pacífico S.A. de C.V.", phone: "6641234567" });
  await send("/api/modulo-insumos", { name: "Cartulina sulfatada de doce puntos", unit: "pz", unitPriceCents: 1234500, minimumQuantity: 10, openingQuantity: 3 });
  if (product?.product?.id) await send("/api/modulo-insumos/instructivos", { productId: product.product.id });
  await send("/api/projects", { name: "RENACER-SUMA + HOGAR capacitación comercial", notas: "Primer ciclo" });
  await sql`insert into conversation (id, organization_id, contact_id, last_message_at, last_inbound_at) values (${`cv_${run}`}, ${org}, ${contact.id}, now(), now()) on conflict do nothing`;

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(`${new URL(page.url()).pathname}: ${error.message}`));
  const paths = ["/dashboard", "/inicio", "/inbox", "/pipeline", "/prospectos", "/contacts", "/bookings", "/tareas", "/projects", "/catalog", "/quotes", "/balance", "/expedientes", "/contratos",
    "/suppliers", "/branches", "/modulo-insumos", "/ofertas", "/volantes", "/broadcasts", "/segmentos", "/hojas", "/notificaciones", "/agent", "/automations", "/cuenta", "/settings", "/settings/team", "/settings/business", ...["activity", "agent", "branding", "calendar", "connections", "data-cleanup", "email", "google", "intel", "marketing", "modules", "notifications", "pipelines", "plan", "roles", "security", "sessions", "suppliers", "whatsapp", "zernio"].map((name) => `/settings/${name}`), "/settings/integrations"];
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of paths) {
      const before = errors.length;
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => undefined);
      await page.waitForTimeout(500);
      // Un módulo apagado contesta «no existe» a media carga y Next lo reporta como error 419 de React. En cualquier otra pantalla sí cuenta.
      if (await page.getByRole("heading", { name: "404", exact: true }).count()) errors.push(...errors.splice(before).filter((message) => !message.includes("#419")));
      const tabs = page.locator('main [role="tablist"]').first().locator('[role="tab"]');
      const names = await tabs.allInnerTexts().catch(() => []);
      for (let i = 0; i < Math.max(names.length, 1); i += 1) {
        if (names.length) { await tabs.nth(i).click().catch(() => undefined); await page.waitForTimeout(500); }
        const found = await page.evaluate(scan);
        const label = `${width} px ${path}${names[i] ? ` · ${names[i].trim().replace(/\s+/g, " ")}` : ""}`;
        const ok = found.over.length === 0 && found.cut.length === 0 && !found.wide;
        if (!ok && SHOTS) await page.screenshot({ path: `${SHOTS}/encimado-${width}-${path.replaceAll("/", "_")}-${i}.png` });
        check(`${label}: sin textos cortados ni encimados`, ok, found);
      }
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/quotes");
  await page.locator("main li span.tabular-nums").first().evaluate((node) => { node.style.transform = "translate(230px, -14px)"; });
  check("la revisión sí nota un monto encimado", (await page.evaluate(scan)).over.some((pair) => pair.includes("$")));

  for (const path of ["/catalog", "/quotes", "/pipeline", "/hojas"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => undefined);
    const openers = page.locator('main [aria-haspopup="menu"]:visible');
    for (let i = 0; i < await openers.count(); i += 1) {
      await openers.nth(i).scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await openers.nth(i).click();
      const menu = page.locator('[role="menu"]:visible').last();
      await menu.waitFor();
      const shown = await menu.evaluate((node) => {
        const box = node.getBoundingClientRect();
        // Lo que recorta la esquina redonda no es del menú: se mira justo dentro de la curva.
        const inset = Math.ceil(parseFloat(getComputedStyle(node).borderTopLeftRadius) * 0.3) + 4;
        const covered = [[box.left + inset, box.top + inset], [box.right - inset, box.top + inset], [box.left + inset, box.bottom - inset], [box.right - inset, box.bottom - inset]].filter(([x, y]) => !node.contains(document.elementFromPoint(x, y)));
        return { left: Math.round(box.left), right: Math.round(box.right), covered: covered.length };
      });
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/menu-${path.slice(1)}-${i}.png` });
      check(`${path}: el menú ${i + 1} se ve completo`, shown.left >= 0 && shown.right <= 390 && shown.covered === 0, shown);
      await page.keyboard.press("Escape");
    }
  }

  // ── Un instructivo se borra; si ya se elaboró con él, esa elaboración se queda ──
  const list = async () => (await send("/api/modulo-insumos/instructivos", undefined, "GET"))?.instructivos ?? [];
  const [recipe] = await list();
  if (recipe) {
    const [version] = await sql`select id from modulo_insumos_instruction_version where instruction_id = ${recipe.id} limit 1`;
    const copy = (await send(`/api/modulo-insumos/instructivos/${recipe.id}/duplicate`)).instructivo;
    const columns = await sql`select column_name, data_type, is_nullable, column_default from information_schema.columns where table_name = 'modulo_insumos_production'`;
    const row = { id: `moip_${run}`, organization_id: org, instruction_id: recipe.id, instruction_version_id: version.id };
    for (const column of columns) if (!(column.column_name in row) && column.is_nullable === "NO" && column.column_default === null) row[column.column_name] = /int|numeric/.test(column.data_type) ? 1 : /json/.test(column.data_type) ? sql.json([]) : /time/.test(column.data_type) ? new Date() : `x${run}`;
    await sql`insert into modulo_insumos_production ${sql(row)}`;
    await page.goto("/modulo-insumos");
    await page.getByRole("tab", { name: "Instructivos" }).click();
    for (const target of [copy, recipe]) {
      await page.getByRole("button", { name: `Borrar ${target.name}`, exact: true }).click();
      await page.getByRole("button", { name: "Borrar", exact: true }).click();
      await page.getByRole("button", { name: `Borrar ${target.name}`, exact: true }).waitFor({ state: "detached" });
    }
    check("los instructivos borrados ya no salen", (await list()).length === 0);
    const [{ left }] = await sql`select count(*)::int as left from modulo_insumos_production where organization_id = ${org}`;
    const [{ rows }] = await sql`select count(*)::int as rows from modulo_insumos_instructive where organization_id = ${org}`;
    check("la elaboración se conserva y la copia sin uso se borra de verdad", left === 1 && rows === 1, { left, rows });
  } else check("hay un instructivo para borrar", false);
  check("sin errores en pantalla", errors.length === 0, errors.slice(0, 3));
} catch (error) {
  failures++;
  console.error(error);
} finally {
  await browser.close();
  await sql.end();
}
process.exitCode = failures ? 1 : 0;

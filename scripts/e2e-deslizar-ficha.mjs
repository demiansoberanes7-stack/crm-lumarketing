/**
 * En el teléfono, deslizar a la izquierda abre los datos de la persona: dentro
 * de un chat y sobre su renglón en la Bandeja, Prospectos y Clientes.
 * Requiere una base local y ALLOW_SIGNUP=true.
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
const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const post = async (path, data) => {
  const res = await context.request.post(path, { data, headers: { origin: BASE } });
  const body = await res.json().catch(() => null);
  if (!res.ok()) throw new Error(`${path}: ${res.status()} ${JSON.stringify(body)}`);
  return body;
};

try {
  const email = `deslizar-${run}@e2e.test`;
  await post("/api/auth/sign-up/email", { email, password: "clave-de-prueba-1", name: "Dueña" });
  await post("/api/auth/organization", { name: `Deslizar ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from "user" u join member m on m.user_id = u.id where u.email = ${email}`;
  const { contact: ana } = await post("/api/contacts", { name: "Ana Prueba", phone: "5216641110001", isCustomer: false });
  await post("/api/contacts", { name: "Leo Cliente", phone: "5216641110002", isCustomer: true });
  await sql`insert into conversation (id, organization_id, contact_id, last_message_at, last_inbound_at) values (${`cv_${run}`}, ${org}, ${ana.id}, now(), now()) on conflict do nothing`;
  const [chat] = await sql`select id from conversation where contact_id = ${ana.id}`;
  for (let i = 0; i < 30; i += 1) {
    await sql`insert into message (id, organization_id, conversation_id, wa_message_id, direction, type, text, status, created_at)
      values (${`msg_${run}_${i}`}, ${org}, ${chat.id}, ${`wamid.${run}.${i}`}, ${i % 2 ? "out" : "in"}, 'text', ${`Mensaje de prueba ${i}`}, 'delivered', now() - ${`${40 - i} minutes`}::interval)`;
  }

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = (name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });
  const touch = await context.newCDPSession(page);
  const send = (type, touchPoints) => touch.send("Input.dispatchTouchEvent", { type, touchPoints });
  /** `hold` mira la pantalla con el dedo todavía puesto. */
  const swipe = async (from, to, y, dy = 0, hold) => {
    await send("touchStart", [{ x: from, y }]);
    for (let i = 1; i <= 8; i += 1) {
      await send("touchMove", [{ x: from + ((to - from) * i) / 8, y: y + (dy * i) / 8 }]);
      await page.waitForTimeout(30);
    }
    await hold?.();
    await send("touchEnd", []);
    await page.waitForTimeout(450);
  };
  const menuOpen = () => page.locator("#menu-principal").evaluate((node) => node.getBoundingClientRect().left === 0 && getComputedStyle(node).visibility === "visible");
  const middle = async (locator) => { const box = await locator.boundingBox(); return box.y + box.height / 2; };

  // ── Pestañas: deslizar la pantalla pasa a la de junto ──
  const tabsAt = async (path, active, order) => {
    await page.goto(path);
    const current = page.locator(active).first();
    await current.waitFor();
    await page.waitForTimeout(900);
    const seen = [await current.innerText()];
    for (let i = 0; i < 2; i += 1) { await swipe(320, 90, 700); seen.push(await current.innerText()); }
    await swipe(90, 320, 700);
    seen.push(await current.innerText());
    check(`en ${path} deslizar cambia de pestaña y regresa`, order.every((name, i) => seen[i]?.startsWith(name)) && !(await menuOpen()), seen);
  };
  await tabsAt("/modulo-insumos", 'main [role="tab"][aria-selected="true"]', ["Insumos", "Instructivos", "Elaboración", "Instructivos"]);
  await tabsAt("/balance", 'main [role="tab"][aria-selected="true"]', ["Balance", "Crédito", "Deudas", "Crédito"]);
  await page.goto("/pipeline");
  const stage = page.locator('main [data-swipe-tabs] [aria-pressed="true"]');
  await stage.waitFor({ state: "attached" });
  await page.waitForTimeout(900);
  const stageName = () => stage.textContent();
  const first = await stageName();
  await swipe(320, 90, 700);
  const second = await stageName();
  check("en Pipeline deslizar pasa a la primera etapa", first.startsWith("Todas") && !second.startsWith("Todas"), [first, second]);
  await swipe(90, 320, 700);
  check("y deslizar de regreso vuelve a «Todas» sin abrir el menú", (await stageName()).startsWith("Todas") && !(await menuOpen()));
  await shot("deslizar-pestanas");
  await swipe(90, 330, 700);
  check("en la primera pestaña, a la derecha sigue abriendo el menú", await menuOpen());

  await page.goto("/settings/branding");
  await page.locator('[data-settings-tab="Marca"]').waitFor();
  await page.waitForTimeout(900);
  const settingsPath = async (from, to, path) => { await swipe(from, to, 790); await page.waitForURL(`**${path}`, { timeout: 15_000 }).catch(() => undefined); await page.waitForTimeout(900); return new URL(page.url()).pathname === path; };
  check("en Ajustes deslizar pasa a la pantalla de junto", await settingsPath(320, 90, "/settings/ficha"), page.url());
  check("y de regreso", await settingsPath(90, 320, "/settings/branding") && !(await menuOpen()), page.url());
  await page.goto("/settings/ficha");
  await page.waitForTimeout(1200);
  await swipe(320, 90, 790);
  await page.waitForTimeout(2500);
  check("en la última pantalla sigue el apartado de junto", !["/settings/ficha", "/settings/branding"].includes(new URL(page.url()).pathname), page.url());

  // ── Tocar en el menú el módulo abierto ──
  await page.goto("/inbox");
  await page.getByText("Ana Prueba").first().click();
  await page.locator("[data-chat-open]").waitFor();
  await page.waitForTimeout(600);
  await swipe(90, 330, 300);
  await page.locator("#menu-principal").getByRole("link", { name: "Bandeja" }).tap();
  await page.waitForTimeout(1500);
  check("tocar Bandeja dentro de un chat regresa a la lista", (await page.locator("[data-chat-open]").count()) === 0 && await page.getByText("Ana Prueba").first().isVisible() && !(await menuOpen()));
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  for (const [path, name, slug] of [["/prospectos", "Ana Prueba", "prospectos"], ["/contacts", "Leo Cliente", "clientes"]]) {
    console.log(`== ${path} ==`);
    await page.goto(path);
    const row = page.locator("[data-swipe-open]", { hasText: name });
    await row.waitFor();
    await page.waitForTimeout(600);
    const ficha = page.getByRole("dialog", { name: `Ficha de ${name}` });
    const y = await middle(row);
    await swipe(300, 285, y, 160);
    check("mover el dedo hacia abajo no abre la ficha", (await ficha.count()) === 0);
    await swipe(300, 265, y);
    check("un roce corto regresa el renglón a su lugar", (await ficha.count()) === 0 && (await row.evaluate((node) => node.style.transform)) === "");
    await swipe(330, 180, y, 0, async () => {
      check("asoma «Ver datos» sin ensanchar la pantalla", (await row.getByText("Ver datos").isVisible()) && (await fits()));
      await shot(`${slug}-deslizando`);
    });
    check("deslizar a la izquierda abre la ficha", await ficha.isVisible());
    await shot(`${slug}-ficha`);
    const note = ficha.getByPlaceholder("Escribe una nota para agregarla al historial…");
    await note.fill("Sin guardar");
    await ficha.getByRole("heading", { name }).first().click();
    await page.waitForTimeout(400);
    await swipe(120, 340, 60);
    check("con una nota sin guardar, deslizar no la cierra", await ficha.isVisible());
    await note.fill("");
    await ficha.getByRole("heading", { name }).first().click();
    await page.waitForTimeout(400);
    await swipe(120, 340, 60);
    check("deslizar a la derecha la cierra", (await ficha.count()) === 0);
    check("y no abre el menú", !(await menuOpen()));
    await swipe(90, 320, y);
    check("a la derecha sobre la lista sigue saliendo el menú", await menuOpen());
  }

  console.log("== Chat ==");
  await page.goto("/inbox");
  const row = page.locator("[data-swipe-open]", { hasText: "Ana Prueba" });
  await row.waitFor();
  await page.waitForTimeout(600);
  const panel = page.locator("section[data-no-swipe]");
  const shown = async () => { const box = await panel.boundingBox(); return box !== null && Math.abs(box.x + box.width - 390) < 2; };
  await swipe(330, 180, await middle(row));
  check("deslizar un chat de la lista lo abre con sus datos", (await page.locator("[data-chat-open]").isVisible()) && (await shown()));
  await swipe(150, 340, 60);
  check("deslizar a la derecha guarda los datos y deja el chat", !(await shown()) && (await page.locator("[data-chat-open]").isVisible()) && !(await menuOpen()));
  await page.locator("[data-chat-open]").getByText("Mensaje de prueba 29").waitFor();
  await swipe(300, 280, 300, 200);
  check("recorrer los mensajes no saca los datos", !(await shown()));
  await swipe(320, 160, 400, 0, async () => {
    const box = await panel.boundingBox();
    check("el panel sigue al dedo", box.x > 180 && box.x < 300, box);
    await shot("chat-deslizando");
  });
  check("deslizar el chat a la izquierda saca los datos", await shown());
  await shot("chat-datos");
  await swipe(150, 340, 60);
  const field = page.locator("[data-chat-open] textarea").first();
  await swipe(300, 120, await middle(field));
  check("deslizar donde se escribe no los saca", !(await shown()));
  await page.locator("[data-chat-open]").evaluate((node) => {
    const audio = document.createElement("audio");
    audio.controls = true; audio.id = "audio-prueba"; audio.style.cssText = "position:fixed;top:300px;left:40px;width:300px;z-index:20";
    node.append(audio);
  });
  await swipe(300, 120, 325);
  check("mover la barra de un audio no los saca", !(await shown()));
  await swipe(90, 300, 325);
  check("ni saca el menú", !(await menuOpen()));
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

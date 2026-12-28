/**
 * E2E: un pago ya capturado no se cuenta dos veces al cerrar la negociación, la
 * dirección de una web no tapa otra ya compartida y solo administración borra
 * instructivos.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true. SHOTS=<carpeta> guarda capturas.
 */
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo contra localhost");
let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
};
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => undefined });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const run = Date.now().toString(36);
const password = "clave-de-prueba-1";
const emailOf = (who) => `${who}-${run}@e2e.test`;

async function enter(path, data) {
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const call = async (url, method = "GET", body) => {
    const res = await context.request.fetch(url, { method, headers: { origin: BASE }, ...(body === undefined ? {} : { data: body }) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const must = async (...args) => {
    const res = await call(...args);
    if (res.status >= 400) throw new Error(`${args[1] ?? "GET"} ${args[0]}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  await must(path, "POST", data);
  return { context, call, must };
}
const signUp = (who, name) => enter("/api/auth/sign-up/email", { email: emailOf(who), password, name });

try {
  const owner = await signUp("duena", "Dueña");
  await owner.must("/api/auth/organization", "POST", { name: `Cierres ${run}` });
  await owner.must("/api/settings/team", "POST", { name: `Maria${run}`, email: emailOf("maria"), password, role: "member" });
  const maria = await enter("/api/auth/sign-in/email", { email: emailOf("maria"), password });
  const mariaId = (await owner.must("/api/members")).members.find((member) => member.email === emailOf("maria")).userId;
  const [{ org }] = await sql`select m.organization_id as org from member m where m.user_id = ${mariaId}`;
  const ingresos = async () => (await owner.must("/api/finances/balance")).balance.ingresos;

  // ── La comisión ya estaba en Contabilidad ──
  const TITLE = `Casa Encino ${run}`;
  const { id } = await owner.must("/api/expedientes", "POST", { title: TITLE, assignedUserId: mariaId });
  const balance = `/api/expedientes/${id}/balance`;
  await owner.must("/api/charges", "POST", { monto: 1_000_000, metodo: "Efectivo", referencia: "Otro pago" });
  await owner.must("/api/charges", "POST", { monto: 5_000_000, metodo: "Transferencia", referencia: "Comisión Encino" });
  await owner.must(balance, "PATCH", { gananciaCents: 5_000_000 });

  const page = await owner.context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shot = (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  await page.goto("/expedientes");
  await page.getByRole("button", { name: new RegExp(TITLE) }).first().tap();
  const card = page.locator("section[data-expediente-balance]");
  await card.getByRole("button", { name: "Cerrar negociación" }).tap();
  await page.getByText("¿Ya registraste este ingreso en Contabilidad?").waitFor();
  check("antes de cerrar pregunta si el ingreso ya está capturado", (await ingresos()) === 6_000_000);
  await shot("cerrar-pregunta");
  await page.locator("[data-register-option=existente]").tap();
  const picker = card.getByLabel("Pago de Contabilidad");
  check("propone el pago del mismo monto", (await picker.locator("option:checked").textContent()).includes("Comisión Encino"));
  await picker.scrollIntoViewIfNeeded();
  await shot("cerrar-pago");
  await card.getByRole("button", { name: "Cerrar con este pago" }).tap();
  await card.getByText("Utilidad final").waitFor();
  check("el ingreso no se cuenta dos veces", (await ingresos()) === 6_000_000, await ingresos());
  check("dice qué pago es el ingreso", await card.getByText("que ya estaba en Contabilidad").isVisible());
  await shot("cerrar-listo");
  await owner.must(balance, "PATCH", { gananciaCents: 5_500_000 });
  check("corregir la ganancia no cambia un pago capturado a mano", (await ingresos()) === 6_000_000, await ingresos());
  await owner.must(balance, "PATCH", { status: "abierto" });
  check("al reabrir, ese pago se conserva", (await ingresos()) === 6_000_000, await ingresos());

  await page.reload();
  await page.getByRole("button", { name: new RegExp(TITLE) }).first().tap();
  await card.getByRole("button", { name: "Cerrar negociación" }).tap();
  await page.locator("[data-register-option=nuevo]").tap();
  await card.getByText("Utilidad final").waitFor();
  check("si no estaba capturado, la ganancia entra como ingreso nuevo", (await ingresos()) === 11_500_000, await ingresos());
  await owner.must(balance, "PATCH", { status: "abierto" });
  check("y al reabrir se retira", (await ingresos()) === 6_000_000, await ingresos());

  const pagos = (await owner.must(`${balance}/ingresos`)).ingresos;
  const comision = pagos.find((item) => item.monto === 5_000_000).id;
  await owner.must(balance, "PATCH", { status: "cerrado", paymentId: comision });
  const otro = (await owner.must("/api/expedientes", "POST", { title: `Terreno ${run}` })).id;
  let res = await owner.call(`/api/expedientes/${otro}/balance`, "PATCH", { status: "cerrado", paymentId: comision });
  check("un pago no cierra dos expedientes", res.status === 409, res);
  const libre = pagos.find((item) => item.monto === 1_000_000).id;
  await owner.must(`/api/expedientes/${otro}/balance`, "PATCH", { status: "cerrado", paymentId: libre });
  check("sin ganancia escrita se toma la del pago", (await owner.must(`/api/expedientes/${otro}/balance`)).gananciaCents === 1_000_000);
  check("la asesora no ve los pagos", (await maria.call(`${balance}/ingresos`)).status === 403);
  res = await owner.call("/api/reports?periodo=actual");
  if (res.status !== 404) check("el reporte cuenta el ingreso para la responsable del expediente", res.json.report.advisors.find((row) => row.name === `Maria${run}`)?.incomeCents === 5_000_000, res.json.report.advisors);

  // ── Otro negocio no usa ni ve esos pagos ──
  const vecino = await signUp("vecino", "Vecino");
  const compartido = `casa-compartida-${run}`;
  const [{ id: product }] = [(await owner.must("/api/catalog", "POST", { tipo: "producto", name: "Casa compartida", price: 100, stock: 1 })).product];
  await sql`insert into short_link (slug, organization_id, kind, target_id) values (${compartido}, ${org}, 'ficha', ${product})`;
  await vecino.must("/api/auth/organization", "POST", { name: `Casa compartida ${run}` });
  const [{ slug: nuevo }] = await sql`select o.slug from organization o join member m on m.organization_id = o.id join "user" u on u.id = m.user_id where u.email = ${emailOf("vecino")}`;
  check("un negocio nuevo no toma la dirección de un enlace compartido", nuevo !== compartido, nuevo);
  const ajeno = (await vecino.must("/api/expedientes", "POST", { title: "Ajeno" })).id;
  await vecino.must(`/api/expedientes/${ajeno}/balance`, "PATCH", { gananciaCents: 100 });
  res = await vecino.call(`/api/expedientes/${ajeno}/balance`, "PATCH", { status: "cerrado", paymentId: libre });
  check("otro negocio no liga un pago que no es suyo", res.status === 409, res);

  // ── La web de una persona no tapa lo ya compartido ──
  const web = async (who, userId, slug) => {
    const { configId } = await who.must("/api/settings/advisor-catalog/configs", "PUT", { userId, advisorSlug: `web-${userId.slice(-6).toLowerCase()}`, visibilityMode: "public", selectionMode: "all", status: "published", headline: "Mi web" });
    const { themes } = await who.must("/api/settings/advisor-catalog/themes?key=crm-web-reference");
    const themeId = themes[0]?.id ?? (await who.must("/api/settings/advisor-catalog/themes", "POST", { key: "crm-web-reference", folderRef: "Prueba", manifest: { version: 1, name: "Web", entry: "index.html", slots: ["advisor"], tokens: {}, assets: ["index.html"] }, css: "", template: "" })).themeId;
    return who.call("/api/settings/advisor-catalog/landing", "PUT", { configId, themeId, customOverrides: {}, publishedUrlSlug: slug, isActive: true });
  };
  const [{ id: vecinoId }] = await sql`select id from "user" where email = ${emailOf("vecino")}`;
  res = await web(vecino, vecinoId, compartido);
  check("una web no toma la dirección de un enlace ya compartido", res.status === 409 && res.json.error.code === "slug_taken", res);
  const propio = `maria${run}`;
  await sql`insert into short_link (slug, organization_id, kind, target_id) values (${propio}, ${org}, 'catalogo', ${mariaId})`;
  res = await web(owner, mariaId, propio);
  check("la persona sí puede usar su propio nombre", res.status === 200, res);
  res = await web(owner, mariaId, propio);
  check("y volver a publicar su web", res.status === 200, res);
  res = await web(vecino, vecinoId, propio);
  check("dos webs no comparten dirección", res.status === 409, res);

  const portales = await vecino.context.newPage();
  const [{ slug: ocupado }] = await sql`insert into short_link (slug, organization_id, kind, target_id) values ('vecino', ${org}, 'ficha', ${`otro-${run}`}) on conflict (slug) do update set slug = excluded.slug returning slug`;
  await portales.goto("/settings/portales");
  await portales.getByRole("button", { name: /publicar mi web|actualizar web/i }).first().tap();
  const aviso = portales.locator('main [role="status"], main [role="alert"]').filter({ hasText: /\S/ }).filter({ hasNotText: "Cargando" }).first();
  await aviso.waitFor();
  check("la web se publica desde la pantalla", (await aviso.innerText()).includes("¡Web publicada!"), await aviso.innerText());
  const [{ published }] = await sql`select published_url_slug as published from advisor_landing_assignment a join advisor_catalog_config c on c.id = a.config_id where c.user_id = ${vecinoId}`;
  check("desde la pantalla, un nombre ocupado se publica con terminación propia", published !== ocupado && published.startsWith("vecino-"), published);

  // ── Instructivos ──
  const { instructivo } = await owner.must("/api/modulo-insumos/instructivos", "POST", { productId: product });
  const [{ id: recipe }] = (await owner.must("/api/modulo-insumos/instructivos")).instructivos.filter((item) => item.productId === product || item.id === instructivo?.id);
  check("una asesora no borra un instructivo", (await maria.call(`/api/modulo-insumos/instructivos/${recipe}`, "DELETE")).status === 403);
  const suya = await maria.context.newPage();
  for (const [who, screen, sees] of [["la asesora no ve", suya, 0], ["la dueña sí ve", page, 1]]) {
    await screen.goto("/modulo-insumos");
    await screen.getByRole("tab", { name: "Instructivos" }).tap();
    await screen.getByRole("button", { name: /^Editar/ }).first().waitFor();
    check(`${who} el botón de borrar`, (await screen.getByRole("button", { name: /^Borrar / }).count()) === sees);
  }
  check("la dueña sí lo borra", (await owner.call(`/api/modulo-insumos/instructivos/${recipe}`, "DELETE")).status === 200);
  check("sin errores en pantalla", errors.length === 0, errors);
} catch (error) {
  check("la prueba terminó", false, String(error?.stack ?? error));
} finally {
  await sql`delete from short_link where slug = 'vecino'`.catch(() => undefined);
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} comprobaciones fallaron` : "\nTodo bien");
process.exit(failures ? 1 : 0);

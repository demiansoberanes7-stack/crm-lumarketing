/**
 * E2E de Hojas de cálculo: rejilla, fórmulas, deshacer, plantillas, importar y
 * exportar, permisos del equipo, dos personas a la vez, contenido hostil y teléfono.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true. SHOTS=<carpeta> guarda capturas.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-hojas solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const equal = (name, actual, expected) => check(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const emailOf = (name) => `${name}-${run}@e2e.test`;

function browserSession() {
  const jar = new Map();
  const call = async (path, method = "GET", data) => {
    const res = await fetch(BASE + path, {
      method, headers: { origin: BASE, cookie: [...jar].map(([key, value]) => `${key}=${value}`).join("; "), "content-type": "application/json" },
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
const sheet = (name, data, patch = {}) => ({ id: Math.random().toString(36).slice(2, 10), name, rows: 30, cols: 10, data, columns: [], heights: {}, merges: {}, comments: {}, styles: {}, freeze: 0, filters: false, ...patch });

const owner = browserSession();
must("alta", await owner("/api/auth/sign-up/email", "POST", { email: emailOf("duena"), password: PASSWORD, name: "Dueña" }));
must("negocio", await owner("/api/auth/organization", "POST", { name: `ARVEO ${run}` }));
const signIn = async (name, label) => {
  must(name, await owner("/api/settings/team", "POST", { name: label, email: emailOf(name), password: PASSWORD, role: "member" }));
  const session = browserSession();
  must(name, await session("/api/auth/sign-in/email", "POST", { email: emailOf(name), password: PASSWORD }));
  return session;
};
const ana = await signIn("ana", "Ana Ruiz");
const beto = await signIn("beto", "Beto Díaz");

process.on("uncaughtException", async (error) => { if (SHOTS) for (const context of browser.contexts()) await context.pages()[0]?.screenshot({ path: `${SHOTS}/falla.png` }).catch(() => undefined); console.error(error); process.exit(1); });
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const pageErrors = [];
async function openAs(session, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"], deviceScaleFactor: SHOTS ? 2 : 1, ...options });
  await context.addCookies([...session.jar].map(([name, value]) => ({ name, value, url: BASE })));
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("dialog", (dialog) => { page.dialogs = [...(page.dialogs ?? []), dialog.message()]; void dialog.accept(); });
  const ui = {
    page,
    cell: (x, y) => page.locator(`.sheet-grid:not([hidden]) .jss_worksheet > tbody > tr > td[data-x="${x}"][data-y="${y}"]`).first(),
    read: async (x, y) => (await ui.cell(x, y).textContent()) ?? "",
    type: async (x, y, text) => { await ui.cell(x, y).click(); await page.keyboard.type(text); await page.keyboard.press("Enter"); },
    select: async (x1, y1, x2, y2) => { await ui.cell(x1, y1).click(); await ui.cell(x2, y2).click({ modifiers: ["Shift"] }); },
    raw: async (x, y) => { await ui.cell(x, y).click(); return page.getByLabel("Contenido de la celda").inputValue(); },
    tool: (name) => page.getByRole("toolbar").getByRole("button", { name, exact: true }).click(),
    item: (name) => page.getByRole("menuitem", { name }).click(),
    tab: (name) => page.getByRole("tab", { name, exact: true }).click(),
    saved: async () => { await page.waitForTimeout(100); await page.getByRole("status").filter({ hasText: /^Guardado$/ }).waitFor(); },
    open: async (id) => { await page.goto(`${BASE}/hojas/${id}`, { timeout: 90_000 }); await ui.cell(0, 0).waitFor({ timeout: 60_000 }); },
    shot: async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); },
  };
  return ui;
}
const create = async (session, name, sheets) => must(name, await session("/api/hojas", "POST", { name, content: { sheets } })).id;
const content = async (session, id) => must("leer", await session(`/api/hojas/${id}`)).file;

const ui = await openAs(owner);
const { page } = ui;

// ── Plantilla, captura y fórmulas ──
await page.goto(`${BASE}/hojas`, { timeout: 90_000 });
await page.getByRole("button", { name: /Plan estratégico/ }).waitFor();
check("la lista vacía ofrece las siete plantillas", (await page.locator("main section button:not([aria-label])").count()) === 7);
await ui.shot("plantillas");
await page.getByRole("button", { name: /Plan estratégico/ }).click();
await page.waitForURL(/\/hojas\/sht/, { timeout: 60_000 });
await ui.cell(0, 0).waitFor({ timeout: 60_000 });
const planId = page.url().split("/").pop();
await ui.type(0, 0, "Cerrar 10 ventas en el trimestre");
await ui.type(1, 0, "Ventas cerradas");
await ui.type(3, 0, "1200000");
await ui.type(4, 0, "300000");
equal("la fórmula de la plantilla calcula y el monto toma formato", [await ui.read(3, 0), await ui.read(5, 0)], ["1,200,000", "25%"]);
await ui.cell(7, 0).dblclick();
await page.locator(".jdropdown-item").filter({ hasText: "En curso" }).click();
await page.waitForTimeout(200);
equal("la lista de opciones escribe la elegida", await ui.read(7, 0), "En curso");
await ui.cell(6, 0).dblclick();
await page.locator(".jcalendar-set-day").filter({ hasText: /^15$/ }).first().click();
await page.keyboard.press("Enter");
await page.waitForTimeout(200);
check("el calendario escribe la fecha", /^15\/\d{2}\/\d{4}$/.test(await ui.read(6, 0)), await ui.read(6, 0));
await ui.shot("editor");
await ui.tab("Resumen");
equal("el resumen lee la otra hoja", [await ui.read(1, 0), await ui.read(1, 3)], ["1", "25%"]);
await ui.shot("resumen");
await ui.saved();
await page.reload();
await ui.cell(0, 0).waitFor();
equal("al recargar está lo guardado", [await ui.read(0, 0), await ui.read(5, 0)], ["Cerrar 10 ventas en el trimestre", "25%"]);

// ── Edición: referencias, deshacer, copiar, rellenar ──
const labId = await create(owner, "Laboratorio", [
  sheet("Datos", [["10", "2", "=A1*B1", "=$A$1+1"], ["20", "3", "=A2*B2"], ["30", "4", "=A3*B3"], ["=SUMA(A1:A3)"]]),
  sheet("Otra hoja", [["=Datos!A3", "=SUMA(Datos!A1:A3)"]]),
]);
await ui.open(labId);
equal("calcula al abrir", [await ui.read(2, 0), await ui.read(0, 3)], ["20", "60"]);
await ui.cell(0, 1).click();
await ui.tool("Filas");
await ui.item("Insertar arriba");
await page.waitForTimeout(200);
equal("insertar una fila recorre rangos y referencias", [await ui.raw(0, 4), await ui.raw(2, 3), await ui.raw(2, 2)], ["=SUMA(A1:A4)", "=A4*B4", "=A3*B3"]);
await ui.tab("Otra hoja");
equal("también las de otra hoja", [await ui.raw(0, 0), await ui.raw(1, 0), await ui.read(0, 0)], ["=Datos!A4", "=SUMA(Datos!A1:A4)", "30"]);
await ui.tab("Datos");
await ui.cell(0, 0).click();
await page.keyboard.press("Control+z");
await page.waitForTimeout(200);
equal("deshacer devuelve filas y fórmulas", [await ui.raw(0, 3), await ui.raw(2, 2), await ui.read(0, 1)], ["=SUMA(A1:A3)", "=A3*B3", "20"]);
await ui.tab("Otra hoja");
equal("y las de la otra hoja", await ui.raw(0, 0), "=Datos!A3");
await ui.tab("Datos");
await ui.cell(0, 0).click();
await page.keyboard.press("Control+y");
await page.waitForTimeout(200);
equal("rehacer las vuelve a mover", [await ui.raw(0, 4), await ui.raw(2, 3)], ["=SUMA(A1:A4)", "=A4*B4"]);
await page.keyboard.press("Control+z");
await page.waitForTimeout(200);

await ui.cell(2, 0).click();
await page.keyboard.press("Control+c");
await ui.cell(4, 0).click();
await page.keyboard.press("Control+v");
await page.waitForTimeout(300);
equal("pegar una fórmula ajusta lo relativo", await ui.raw(4, 0), "=C1*D1");
await ui.cell(3, 0).click();
await page.keyboard.press("Control+c");
await ui.select(3, 1, 3, 2);
await page.keyboard.press("Control+v");
await page.waitForTimeout(300);
equal("pegar repite en la selección y respeta $", [await ui.raw(3, 1), await ui.raw(3, 2)], ["=$A$1+1", "=$A$1+1"]);
await page.evaluate(() => navigator.clipboard.writeText('Uno\t"Dos\nlíneas"\n3\t4'));
await ui.cell(6, 5).click();
await page.keyboard.press("Control+v");
await page.waitForTimeout(300);
equal("pega tablas de Excel, con saltos de línea", [await ui.raw(6, 5), await ui.read(7, 5), await ui.read(7, 6)], ["Uno", "Dos\nlíneas", "4"]);

const drag = async (from, to) => {
  await ui.cell(...from).click();
  const corner = await page.locator(".sheet-grid:not([hidden]) .jss_corner").boundingBox();
  const target = await ui.cell(...to).boundingBox();
  await page.mouse.move(corner.x + 3, corner.y + 3);
  await page.mouse.down();
  await page.mouse.move(target.x + 20, target.y + 5, { steps: 6 });
  await page.mouse.move(target.x + 25, target.y + 12, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(300);
};
await ui.type(5, 0, "=A1+1");
await drag([5, 0], [5, 2]);
equal("arrastrar la esquina rellena fórmulas", [await ui.raw(5, 1), await ui.raw(5, 2)], ["=A2+1", "=A3+1"]);
await ui.type(8, 0, "01/03/2026");
await drag([8, 0], [8, 2]);
equal("y continúa fechas", await ui.raw(8, 2), "03/03/2026");

await ui.select(0, 0, 0, 2);
await page.waitForTimeout(150);
equal("la barra suma la selección", (await page.locator("[data-sheet-summary]").innerText()).replace(/\s+/g, " "), "Suma 60 · Promedio 20 · Números 3");
await page.keyboard.press("Control+b");
await page.waitForTimeout(150);
equal("Ctrl + B pone negritas", await ui.cell(0, 1).evaluate((td) => td.style.fontWeight), "bold");
await page.getByLabel("Formato de número").selectOption("moneda");
await page.waitForTimeout(150);
equal("formato de moneda", await ui.read(0, 1), "$20.00");
await ui.tool("Color de relleno");
await page.getByRole("button", { name: "Color #bbf7d0" }).click();
await page.waitForTimeout(150);
equal("color de relleno", await ui.cell(0, 0).evaluate((td) => td.style.backgroundColor), "rgb(187, 247, 208)");
await page.keyboard.press("Control+z");
await page.waitForTimeout(150);
equal("el teclado sigue en la hoja y Ctrl + Z quita el color", await ui.cell(0, 0).evaluate((td) => td.style.backgroundColor), "");
await ui.cell(1, 0).click();
await ui.tool("Ordenar de mayor a menor");
await page.waitForTimeout(200);
equal("ordena por valor y las filas viajan completas", [await ui.read(1, 0), await ui.read(1, 2), await ui.read(0, 0), await ui.read(2, 0)], ["4", "2", "$30.00", "120"]);
await page.keyboard.press("Control+z");
await page.waitForTimeout(200);
equal("deshacer el orden restaura las fórmulas", [await ui.raw(2, 1), await ui.raw(0, 3)], ["=A2*B2", "=SUMA(A1:A3)"]);

await ui.type(0, 6, "=A7");
equal("una referencia circular lo dice", await ui.read(0, 6), "#CIRCULAR!");
await ui.type(1, 6, "=1/0");
equal("dividir entre cero lo dice", await ui.read(1, 6), "#¡DIV/0!");
await ui.type(2, 6, "=NOEXISTE(1)");
check("una función desconocida lo dice", (await ui.read(2, 6)).startsWith("#"), await ui.read(2, 6));

await ui.cell(1, 0).click();
await ui.tool("Comentario");
await page.getByRole("dialog").getByLabel("Comentario", { exact: true }).fill("Revisar con Ana");
await page.getByRole("button", { name: "Guardar comentario" }).click();
await ui.cell(1, 0).click();
await ui.tool("Columnas");
await ui.item("Título y tipo de columna…");
await page.getByLabel("Título", { exact: true }).fill("Canal");
await page.getByLabel("Tipo", { exact: true }).selectOption("dropdown");
await page.getByLabel(/Opciones, una/).fill("Facebook\n<img src=x onerror=window.pwned=1>\nGoogle");
await page.getByRole("button", { name: "Aplicar" }).click();
await page.waitForTimeout(300);
check("la columna muestra su título", (await page.locator(".sheet-grid:not([hidden]) thead td[data-x='1']").first().innerText()).includes("Canal"));
await ui.cell(1, 7).dblclick();
await page.locator(".jdropdown-item").first().waitFor();
await page.waitForTimeout(300);
await ui.shot("lista");
check("una opción con HTML se muestra como texto", !(await page.evaluate(() => window.pwned)) && (await page.locator(".jdropdown-item img").count()) === 0);
await page.keyboard.press("Escape");

// ── Hojas del archivo ──
await page.getByRole("button", { name: "Agregar hoja" }).click();
await page.getByRole("tab", { name: "Hoja 1" }).dblclick();
await page.getByLabel("Nombre de la hoja").fill("Metas");
await page.keyboard.press("Enter");
await ui.tab("Datos");
await page.getByRole("button", { name: "Opciones de Datos" }).click();
await ui.item("Cambiar nombre");
await page.getByLabel("Nombre de la hoja").fill("Base 2026");
await page.keyboard.press("Enter");
await ui.tab("Otra hoja");
equal("renombrar una hoja actualiza las fórmulas que la usan", [await ui.raw(0, 0), await ui.read(0, 0)], ["='Base 2026'!A3", "30"]);
await ui.saved();
const lab = await content(owner, labId);
equal("se guardan hojas, comentario, título y estilos", [
  lab.content.sheets.map(({ name }) => name), lab.content.sheets[0].comments.B1, lab.content.sheets[0].columns[1].title, /bold/.test(lab.content.sheets[0].styles.A2), /moneda/.test(lab.content.sheets[0].styles.A2),
], [["Base 2026", "Otra hoja", "Metas"], "Revisar con Ana", "Canal", true, true]);

// ── Exportar e importar ──
const list = async () => { await page.goto(`${BASE}/hojas`); await page.locator("[data-hoja-id]").first().waitFor(); };
const download = async (name) => {
  await page.getByRole("button", { name: "Descargar" }).click();
  const [file] = await Promise.all([page.waitForEvent("download"), ui.item(name)]);
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
};
const xlsx = await download(/Excel/);
const parts = Object.fromEntries(Object.entries(unzipSync(xlsx.bytes)).map(([path, bytes]) => [path, strFromU8(bytes)]));
check("el Excel lleva fórmulas vivas en inglés y su valor", /<f>SUM\('?Base 2026'?!A2:A4\)<\/f><v>60<\/v>/.test(parts["xl/worksheets/sheet2.xml"]), parts["xl/worksheets/sheet2.xml"]);
equal("y el nombre del archivo", xlsx.name, "Laboratorio.xlsx");
const csv = await download(/csv/);
check("el CSV lleva lo que se ve", csv.bytes.toString("utf8").includes("30,60"), csv.bytes.toString("utf8").slice(0, 200));

await list();
await page.getByLabel("Archivo a importar").setInputFiles({ name: "Ventas marzo.xlsx", mimeType: "application/octet-stream", buffer: xlsx.bytes });
await page.waitForURL(/\/hojas\/sht/);
await ui.cell(0, 0).waitFor();
equal("reimporta el Excel con valores", [await page.getByLabel("Nombre del archivo").inputValue(), await ui.read(1, 0), await ui.read(0, 2)], ["Ventas marzo", "Canal", "20"]);
await list();
await page.getByLabel("Archivo a importar").setInputFiles({ name: "ansi.csv", mimeType: "text/csv", buffer: Buffer.from("Campaña;Gasto\r\n\r\nOto\xf1o;1200.5\r\n", "latin1") });
await page.waitForURL(/\/hojas\/sht/);
await ui.cell(0, 0).waitFor();
equal("importa un CSV de Excel con acentos y punto y coma", [await ui.read(0, 0), await ui.read(0, 2), await ui.read(1, 2)], ["Campaña", "Otoño", "1,200.5"]);
await list();
await page.getByLabel("Archivo a importar").setInputFiles({ name: "roto.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from(zipSync({ "a.txt": strToU8("no soy excel") })) });
await page.getByRole("alert").filter({ hasText: "No se pudo leer el archivo" }).waitFor();
check("un Excel dañado se explica", true);
await ui.shot("lista-archivos");

// ── Filtros ──
const filterId = await create(owner, "Filtros", [sheet("Lista", [["Renta & venta", "1"], ["Solo renta", "2"], ["Renta & venta", "3"]], { filters: true })]);
await ui.open(filterId);
await page.locator(".jss_column_filter[data-x='0']").click();
await page.locator(".jdropdown-item").filter({ hasText: /^Renta & venta$/ }).click();
await ui.cell(3, 5).click().catch(() => undefined);
await page.waitForTimeout(300);
equal("el filtro deja solo las filas elegidas", [await ui.cell(0, 0).isVisible(), await ui.cell(0, 1).isVisible(), await ui.cell(0, 2).isVisible()], [true, false, true]);

// ── Contenido hostil guardado por otra cuenta ──
const XSS = '<img src=x onerror="window.pwned=1">';
const hostile = await create(ana, `Hostil ${XSS}`.slice(0, 80), [sheet(`<b onclick=1>x`.replace(/[*?/\\:!]/g, ""), [
  [XSS, `=1+constructor.constructor("window.pwned=1")()`, `="${XSS.replaceAll('"', '""')}"`, `"+(window.pwned=1)+"`], [`=A1+D1`, `=${"A1:B2".repeat(3)}`],
], { columns: [{ title: XSS }, {}, {}, { type: "dropdown", options: [XSS] }], comments: { A1: XSS }, filters: true, styles: { A1: "background-color: red; background-image: url(https://e2e.invalid/x); position: fixed" } })]);
must("compartir", await ana(`/api/hojas/${hostile}`, "PATCH", { visibility: "team_edit" }));
equal("el estilo peligroso no se guarda", (await content(ana, hostile)).content.sheets[0].styles.A1, "background-color: red");
await ui.open(hostile);
await ui.type(4, 0, "=D1&C1");
await page.locator(".jss_column_filter[data-x='0']").click();
await page.waitForTimeout(500);
await ui.shot("filtro");
await page.keyboard.press("Escape");
await ui.cell(3, 0).dblclick();
await page.waitForTimeout(500);
await page.keyboard.press("Escape");
await ui.cell(0, 0).click({ button: "right" });
await page.waitForTimeout(300);
await page.keyboard.press("Escape");
equal("nada de lo guardado se ejecuta", [await page.evaluate(() => window.pwned ?? null), await page.locator(".sheet-grid img").count()], [null, 0]);
equal("el texto con HTML se ve tal cual", await ui.read(0, 0), XSS);

// ── Permisos ──
equal("un asesor no ve lo privado de la dueña", [(await beto(`/api/hojas/${labId}`)).status, must("lista", await beto("/api/hojas")).files.some((file) => file.id === labId)], [404, false]);
const body = { version: lab.version, name: "X", content: lab.content };
equal("ni lo guarda, comparte o borra", [(await beto(`/api/hojas/${labId}`, "PUT", body)).status, (await beto(`/api/hojas/${labId}`, "PATCH", { visibility: "team_edit" })).status, (await beto(`/api/hojas/${labId}`, "DELETE")).status], [404, 404, 404]);
await ui.open(labId);
await page.getByRole("button", { name: "Compartir" }).click();
await page.getByRole("menuitemradio", { name: "Todo el equipo puede ver" }).click();
await page.waitForTimeout(500);
equal("compartida para ver, no se puede guardar", [(await beto(`/api/hojas/${labId}`)).status, (await beto(`/api/hojas/${labId}`, "PUT", body)).status], [200, 403]);
const reader = await openAs(beto);
await reader.open(labId);
await reader.cell(0, 0).dblclick();
await reader.page.keyboard.type("9");
await reader.page.keyboard.press("Delete");
equal("solo lectura: sin barra ni edición", [await reader.page.getByRole("toolbar").count(), await reader.read(0, 0), await reader.page.getByText("Solo lectura").count()], [0, "$10.00", 1]);
await reader.page.context().close();
equal("rechaza contenido inválido", (await owner("/api/hojas", "POST", { name: "x", content: { sheets: [] } })).status, 422);
const stranger = browserSession();
must("otra", await stranger("/api/auth/sign-up/email", "POST", { email: emailOf("otra"), password: PASSWORD, name: "Otra" }));
must("otra org", await stranger("/api/auth/organization", "POST", { name: `Otra ${run}` }));
equal("otro negocio no la alcanza", (await stranger(`/api/hojas/${labId}`)).status, 404);

// ── Dos personas a la vez y sin red ──
must("editar", await owner(`/api/hojas/${labId}`, "PATCH", { visibility: "team_edit" }));
await ui.open(labId);
const current = await content(beto, labId);
must("beto guarda", await beto(`/api/hojas/${labId}`, "PUT", { version: current.version, name: "Laboratorio de Beto", content: current.content }));
await ui.type(9, 9, "mi cambio");
await page.getByRole("alert").filter({ hasText: "Beto Díaz guardó cambios" }).waitFor();
await ui.shot("conflicto");
equal("el conflicto no pisa a la otra persona", (await content(owner, labId)).name, "Laboratorio de Beto");
await page.getByRole("button", { name: /en una copia/ }).click();
await page.waitForURL((url) => url.pathname.startsWith("/hojas/sht") && !url.pathname.endsWith(labId));
await ui.cell(9, 9).waitFor();
equal("y mis cambios quedan en una copia", await ui.read(9, 9), "mi cambio");
await page.context().setOffline(true);
await ui.type(9, 8, "sin red");
await page.getByRole("status").filter({ hasText: "No se guardó" }).waitFor();
await page.context().setOffline(false);
await page.getByRole("button", { name: "Reintentar" }).click();
await ui.saved();
check("sin conexión avisa y al volver guarda", true);
await ui.type(9, 7, "al salir");
await page.getByRole("link", { name: "Volantes" }).first().click();
await page.waitForURL(/volantes/);
await page.waitForTimeout(800);
const copy = must("lista", await owner("/api/hojas")).files.find((file) => file.name.endsWith("(mi copia)"));
equal("salir por el menú guarda lo último", (await content(owner, copy.id)).content.sheets[0].data[7]?.[9], "al salir");

// ── Teléfono y tema oscuro ──
const wideId = await create(owner, "IDEAS", [sheet("EFRAIN", [["Tema", "Idea"], ["Reel", "Recorrido por la terraza con la vista al mar y el precio al final para que pregunten por mensaje directo"], ["Historia", "Encuesta: ¿jardín o alberca?"]], { columns: [{ width: 90 }, { width: 900 }, { width: 200 }], freeze: 2, styles: { A1: "font-weight: bold", B1: "font-weight: bold" } })]);
const phone = await openAs(owner, { ...devices["iPhone 13"], deviceScaleFactor: undefined, defaultBrowserType: undefined });
await phone.open(planId);
{
  const tel = phone.page;
  const bar = tel.getByLabel("Contenido de la celda");
  const picked = () => tel.locator("[data-sheet-cell]").textContent();
  const keyboard = (height) => tel.evaluate((next) => {
    if (next) Object.defineProperty(window.visualViewport, "height", { configurable: true, get: () => next });
    else delete window.visualViewport.height;
    window.visualViewport.dispatchEvent(new Event("resize"));
  }, height);
  const focused = () => bar.evaluate((field) => field === document.activeElement);
  const grid = () => tel.evaluate(() => {
    const sheet = document.querySelector(".sheet-grid:not([hidden]) .jss_content");
    return { left: Math.round(sheet.scrollLeft), top: Math.round(sheet.scrollTop) };
  });
  /** Todo lo que no es la hoja: si algo de esto cambia, la pantalla se movió. */
  const frame = () => tel.evaluate(() => JSON.stringify([
    window.scrollX, window.scrollY, document.querySelector("main").scrollTop,
    ...["header input", ".sheet-host", "[data-sheet-cell]", "[role=tablist]"].map((name) => { const box = document.querySelector(`main ${name}`).getBoundingClientRect(); return [box.left, box.top].map(Math.round); }),
  ]));
  const touch = await tel.context().newCDPSession(tel);
  /** Deslizar de verdad: con el gesto del navegador, no cambiando el scroll a mano. */
  const swipe = async (x, y, dx, dy, wait = 0) => {
    const at = (step) => [{ x: x + (dx * step) / 8, y: y + (dy * step) / 8 }];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    if (wait) await tel.waitForTimeout(wait);
    for (let step = 1; step <= 8; step++) { await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(step) }); await tel.waitForTimeout(16); }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await tel.waitForTimeout(400);
  };

  await phone.cell(0, 1).tap();
  const start = await frame();
  const cell = await picked();
  await phone.shot("telefono");
  await swipe(200, 450, 0, -250, 600);
  check("deslizar hacia arriba recorre la hoja", (await grid()).top > 100, JSON.stringify(await grid()));
  equal("deslizar no mueve la pantalla, no cambia de celda ni abre el teclado", [await frame(), await picked(), await focused(), await tel.locator(".jss_worksheet td.editor").count()], [start, cell, false, 0]);
  await swipe(200, 350, 0, 250);
  await swipe(200, 350, 0, 250);
  await swipe(200, 350, 150, 0);
  equal("al llegar al borde, seguir jalando no mueve la pantalla", [await frame(), await grid()], [start, { left: 0, top: 0 }]);
  await swipe(300, 350, -200, 0);
  equal("los números de fila siguen a la vista al ir de lado", [(await grid()).left > 50, await tel.evaluate(() => Math.round(document.querySelector(".sheet-grid:not([hidden]) tbody td.jss_row").getBoundingClientRect().left))], [true, 0]);
  await swipe(100, 350, 250, 0);

  await phone.cell(0, 1).tap();
  await phone.cell(0, 1).tap();
  check("tocar otra vez la celda deja escribir en la barra de abajo", await focused());
  await keyboard(420);
  await tel.waitForTimeout(700);
  const typing = await tel.evaluate(() => { const box = (name) => document.querySelector(`main ${name}`).getBoundingClientRect(); return { bar: box("textarea").bottom, cell: box("td.highlight-selected"), host: box(".sheet-host") }; });
  check("con el teclado abierto se ven la barra y la celda", typing.bar <= 420 && typing.cell.bottom <= typing.host.bottom + 1 && typing.cell.top >= typing.host.top && typing.host.height > 150, JSON.stringify(typing));
  await tel.keyboard.type("Desde el teléfono");
  await phone.shot("telefono-escribir");
  await tel.keyboard.press("Enter");
  equal("«siguiente» guarda y baja una celda sin cerrar el teclado", [await phone.read(0, 1), await picked(), await focused()], ["Desde el teléfono", "A3", true]);
  await tel.keyboard.type("Otra meta");
  await phone.cell(1, 1).tap();
  equal("tocar otra celda guarda lo escrito en la suya y deja seguir", [await phone.read(0, 2), await picked(), await focused()], ["Otra meta", "B2", true]);
  await tel.keyboard.type("Sigue");
  await tel.getByRole("button", { name: "Listo" }).tap();
  await keyboard(0);
  await tel.waitForTimeout(700);
  equal("Listo guarda, cierra el teclado y todo vuelve a su lugar", [await phone.read(1, 1), await focused(), await frame()], ["Sigue", false, start]);
  await tel.getByRole("button", { name: "Deshacer", exact: true }).tap();
  equal("Deshacer está a la mano", await phone.read(1, 1), "");

  await tel.getByRole("button", { name: "Formato", exact: true }).tap();
  await tel.getByRole("toolbar").getByRole("button", { name: /Negrita/ }).tap();
  check("el formato se abre con un botón y se aplica", Number(await phone.cell(1, 1).evaluate((td) => getComputedStyle(td).fontWeight)) >= 600);
  check("todo el formato se ve sin deslizar la barra", await tel.getByRole("toolbar").evaluate((tools) => tools.scrollWidth <= tools.clientWidth && document.querySelector(".sheet-host").clientHeight > 180));
  await phone.shot("telefono-formato");
  await tel.getByRole("button", { name: "Formato", exact: true }).tap();
  equal("al cerrarlo la hoja recupera su espacio", await frame(), start);
  await tel.getByRole("button", { name: "Más opciones" }).tap();
  equal("buscar, descargar y compartir están en un solo menú", await tel.locator("[role=menu] button").count(), 6);
  await phone.shot("telefono-menu");
  await tel.keyboard.press("Escape");
  check("la pantalla no se desborda de lado", await tel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await phone.saved();

  // Columnas más anchas que el teléfono, dos de ellas fijas.
  await phone.open(wideId);
  const widths = await tel.evaluate(() => [...document.querySelectorAll(".sheet-grid:not([hidden]) thead td[data-x]")].slice(0, 2).map((td) => Math.round(td.getBoundingClientRect().width)));
  check("una columna muy ancha cabe en el teléfono", widths.every((width) => width < 260), JSON.stringify(widths));
  check("y su texto se lee completo, en varios renglones", await phone.cell(1, 1).evaluate((td) => td.scrollWidth <= td.clientWidth && td.clientHeight > 60));
  await phone.cell(1, 1).tap();
  await phone.shot("telefono-ideas");
  await swipe(300, 350, -200, 0);
  equal("la primera columna se queda fija y la hoja todavía se recorre", [(await grid()).left > 50, await phone.cell(0, 0).evaluate((td) => Math.round(td.getBoundingClientRect().left))], [true, 36]);
  await phone.shot("telefono-ancha");
  await ui.open(wideId);
  check("en la computadora la columna conserva su ancho", (await ui.cell(1, 0).boundingBox()).width >= 890);

  await tel.setViewportSize({ width: 844, height: 340 });
  await phone.open(planId);
  check("acostado también queda espacio para la hoja", (await tel.locator(".sheet-host").boundingBox()).height > 100, String((await tel.locator(".sheet-host").boundingBox()).height));
  await tel.setViewportSize({ width: 390, height: 664 });
}
await phone.page.goto(`${BASE}/hojas`);
await phone.page.locator("[data-hojas-list] li").first().waitFor();
await phone.shot("telefono-lista");
await phone.page.context().close();
await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
await ui.open(planId);
await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
await ui.select(3, 0, 4, 0);
await ui.shot("oscuro");

// ── Borrar ──
await page.goto(`${BASE}/hojas`);
await page.getByRole("button", { name: "Eliminar Plan estratégico" }).click();
await page.getByRole("button", { name: "Sí, eliminar" }).click();
await page.locator(`[data-hoja-id="${planId}"]`).waitFor({ state: "detached" });
equal("borrar pide confirmación y borra", (await owner(`/api/hojas/${planId}`)).status, 404);
equal("sin errores de JavaScript", pageErrors, []);

await browser.close();
console.log(failures ? `\n${failures} fallas` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

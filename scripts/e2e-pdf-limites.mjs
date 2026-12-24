/**
 * E2E de los límites de texto en documentos PDF: el texto nuevo que se pasa se
 * rechaza con un mensaje claro, el que ya estaba guardado se conserva, se edita
 * y se imprime completo, y ningún PDF sale de sus márgenes.
 *
 * Requiere la app en localhost (ALLOW_SIGNUP=true), DATABASE_URL a `zorro_test`
 * y `pdftotext` (poppler-utils). Con PDF_OUT=carpeta conserva los PDF.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("Solo puede ejecutarse contra localhost");
if (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).pathname !== "/zorro_test") throw new Error("Esta prueba requiere la base aislada zorro_test");
const sql = postgres(process.env.DATABASE_URL, { max: 2 });
const OUT = process.env.PDF_OUT ?? mkdtempSync(join(tmpdir(), "pdf-limites-"));

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`);
  if (!ok) failures += 1;
}

const jar = new Map();
async function request(path, method = "GET", data) {
  const res = await fetch(BASE + path, {
    method,
    headers: { origin: BASE, "content-type": "application/json", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  for (const item of res.headers.getSetCookie()) {
    const [pair] = item.split(";");
    jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
  }
  return res;
}
async function api(path, method, data) {
  const res = await request(path, method, data);
  return { status: res.status, json: await res.json().catch(() => null) };
}
async function must(label, promise) {
  const res = await promise;
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
}
/** Palabras irrepetibles: si falta una en el PDF, se perdió texto. */
const words = (prefix, count) => Array.from({ length: count }, (_, i) => `${prefix}${i}`);

/** Descarga un PDF y comprueba márgenes, pie y que no falte ninguna palabra. */
async function checkPdf(name, path, { margin, bottom = 12, expected = [], forbidden = [], method, data }) {
  const res = await request(path, method, data);
  if (res.status !== 200) return check(`${name}: se genera`, false, { status: res.status, body: await res.text() });
  const file = join(OUT, `${name}.pdf`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  const html = execFileSync("pdftotext", ["-bbox", file, "-"], { encoding: "utf8", maxBuffer: 64e6 });
  const outside = [];
  const printed = new Set();
  let page = null;
  let pages = 0;
  for (const line of html.split("\n")) {
    const size = line.match(/<page width="([\d.]+)" height="([\d.]+)"/);
    if (size) { page = { w: +size[1], h: +size[2] }; pages += 1; continue; }
    const word = line.match(/<word xMin="([-\d.]+)" yMin="([-\d.]+)" xMax="([-\d.]+)" yMax="([-\d.]+)">(.*)<\/word>/);
    if (!word) continue;
    const [x0, y0, x1, y1] = word.slice(1, 5).map(Number);
    printed.add(word[5].replace(/[,.;]$/, ""));
    if (x0 < margin - 1 || x1 > page.w - margin + 1 || y0 < 5 || y1 > page.h - bottom) outside.push({ pages, word: word[5], x0, x1, y1 });
  }
  check(`${name}: nada sale de los márgenes (${pages} hojas)`, outside.length === 0, outside.slice(0, 5));
  if (forbidden.length) check(`${name}: no imprime datos internos`, !forbidden.some((word) => printed.has(word)), forbidden);
  const missing = expected.filter((word) => !printed.has(word));
  check(`${name}: no se pierde texto`, missing.length === 0, { faltan: missing.length, de: expected.length, ejemplos: missing.slice(0, 5) });
}

const run = Date.now().toString(36);
const email = `limites-${run}@e2e.test`;
const password = "password-e2e-123";
try {
  await must("alta", api("/api/auth/sign-up/email", "POST", { email, password, name: "Dueña" }));
  await must("negocio", api("/api/auth/organization", "POST", { name: `Límites ${run}` }));
  await must("empresa", api("/api/settings/business", "PUT", {
    companyName: "Inmobiliaria del Pacífico y Asociados", rfc: "XAXX010101000", phone: "664 123 4567", email: "ventas@inmobiliaria.mx",
    address: "Avenida Paseo del Centenario 9580, Zona Urbana Río, Tijuana, Baja California, CP 22010", website: "www.inmobiliaria-del-pacifico.mx",
  }));
  const contactId = (await must("contacto", api("/api/contacts", "POST", { name: "María Fernanda Núñez de la Torre", phone: "6641230001" }))).contact.id;
  const long = (n) => "x".repeat(n);

  // ── Lo nuevo que se pasa se rechaza; en el límite exacto se acepta ──
  const rejects = async (name, path, method, data) => {
    const res = await api(path, method, data);
    check(`rechaza ${name}`, res.status === 422 && /máximo|<=/.test(res.json?.error?.message ?? ""), res);
  };
  await rejects("un título de propiedad largo", "/api/catalog", "POST", { name: long(101), tipo: "inmueble", price: 1 });
  await rejects("una descripción de propiedad larga", "/api/catalog", "POST", { name: "Casa", description: long(2901), tipo: "inmueble", price: 1 });
  await rejects("notas de cotización largas", "/api/quotes", "POST", { items: [{ name: "A", quantity: 1, unitPrice: 1 }], notes: long(501) });
  await rejects("una partida de cotización larga", "/api/quotes", "POST", { items: [{ name: long(101), quantity: 1, unitPrice: 1 }] });
  await rejects("un nombre de proyecto largo", "/api/projects", "POST", { name: long(101) });
  await rejects("una descripción de gasto larga", "/api/expenses", "POST", { descripcion: long(101), categoria: "Otros", monto: 1, metodo: "Efectivo" });
  await rejects("un nombre de empresa largo", "/api/settings/business", "PUT", { companyName: long(81) });
  await rejects("un pie de ficha largo", "/api/settings/ficha-design", "PUT", { footer: long(101) });

  const productId = (await must("propiedad", api("/api/catalog", "POST", {
    name: "C".repeat(100), tipo: "inmueble", price: 250_000_000, caracteristicas: {
      Autos: "2", Calle: "Avenida De Las Aguas", País: "México", Baños: "1", Ciudad: "Tijuana", Estado: "Baja California", Moneda: "MXN", Colonia: "Del. La Presa",
      Latitud: "32.5014766", Longitud: "-116.8568329", Niveles: "2", Recámaras: "3", "Entrega de la propiedad": "Inmediata, con escritura y pagos de servicios al corriente hasta la fecha de la firma ante notario",
    },
  }))).product.id;
  const quoteId = (await must("cotización", api("/api/quotes", "POST", {
    contactId, items: [{ name: "Avalúo", quantity: 1, unitPrice: 9_000_000_000 }, { name: "Trámite", quantity: 12, unitPrice: 150_000 }], notes: "Vigente", paymentConditions: "Contado",
  }))).quoteId;
  const projectId = (await must("proyecto", api("/api/projects", "POST", { name: "Venta", contactId, projectType: "marketing" }))).projectId;
  const itemId = (await must("partida", api(`/api/projects/${projectId}/items`, "POST", { name: "Servicio", quantity: 3, unitPrice: 1_234_567_89 }))).itemId;
  const taskId = (await must("tarea", api(`/api/projects/${projectId}/tasks`, "POST", { title: "Llamar" }))).taskId;
  await must("paso", api(`/api/projects/${projectId}/steps/objetivos`, "PUT", { data: { objetivo: "Vender", meta: "1" } }));
  const offerId = (await must("oferta", api("/api/ofertas", "POST", { contactId, propertyId: productId, message: "Contado" }))).id
    ?? (await must("ofertas", api("/api/ofertas"))).offers[0].id;
  await rejects("un mensaje de oferta largo", `/api/ofertas/${offerId}/events`, "POST", { kind: "nota", message: long(801) });
  await rejects("un título de tarea largo", `/api/projects/${projectId}/tasks`, "POST", { title: long(101) });
  await rejects("un campo de etapa largo", `/api/projects/${projectId}/steps/objetivos`, "PUT", { data: { objetivo: "Vender", meta: long(151) } });
  await must("gasto", api("/api/expenses", "POST", { descripcion: "Publicidad", categoria: "Publicidad", monto: 120_000, metodo: "Transferencia" }));
  await must("pago", api("/api/charges", "POST", { monto: 5_000_000, metodo: "Transferencia", referencia: "SPEI", notas: "Anticipo" }));
  // El caso reportado: notas de dos renglones y una referencia con guion.
  await must("pago con referencia", api("/api/charges", "POST", { monto: 60_000, metodo: "Depósito", referencia: "IDEA CONSTRUCTORA-DESARROLLO WEB", notas: "SE DISEÑÓ UN SITIO WEB PARA EL CLIENTE DAVID DUEÑO DE IDEA" }));
  await must("por cobrar", api("/api/finances/receivables", "POST", { concept: "Saldo", totalAmount: 100_000 }));

  // ── Documentos guardados antes del límite (se escriben directo en la base) ──
  const old = {
    productName: words("titulo", 27), productDescription: words("descripcion", 600), itemName: words("partida", 24), notes: words("nota", 900),
    projectName: words("proyecto", 22), projectNotes: words("alcance", 900), projectItem: words("servicio", 22), projectItemDescription: words("incluye", 185),
    objetivo: words("objetivo", 420), taskTitle: words("tarea", 30), taskDescription: words("pendiente", 700), offer: words("acuerdo", 480),
    expense: words("gasto", 30), paymentNotes: words("pago", 400), concept: words("saldo", 30),
  };
  const text = Object.fromEntries(Object.entries(old).map(([key, value]) => [key, value.join(" ")]));
  // Párrafos y emoji: antes tiraban el PDF del expediente con un error 500.
  text.projectNotes = text.projectNotes.replace(" alcance500 ", "\n\nalcance500 🏠 ");
  await sql`UPDATE catalog_product SET name = ${text.productName}, description = ${text.productDescription} WHERE id = ${productId}`;
  await sql`UPDATE quote_item SET name = ${text.itemName} WHERE quote_id = ${quoteId} AND name = 'Avalúo'`;
  await sql`UPDATE quote SET message = ${text.notes} WHERE id = ${quoteId}`;
  await sql`UPDATE project SET name = ${text.projectName}, notas = ${text.projectNotes} WHERE id = ${projectId}`;
  await sql`UPDATE project_item SET name = ${text.projectItem}, description = ${text.projectItemDescription} WHERE id = ${itemId}`;
  await sql`UPDATE project_step SET data = ${sql.json({ objetivo: text.objetivo, meta: "1" })} WHERE project_id = ${projectId} AND step_key = 'objetivos'`;
  await sql`UPDATE project_task SET title = ${text.taskTitle}, description = ${text.taskDescription} WHERE id = ${taskId}`;
  await sql`UPDATE property_offer_event SET message = ${text.offer} WHERE offer_id = ${offerId}`;
  const [{ organization_id: org }] = await sql`SELECT organization_id FROM project WHERE id = ${projectId}`;
  await sql`UPDATE expense SET descripcion = ${text.expense} WHERE organization_id = ${org}`;
  await sql`UPDATE payment SET notas = ${text.paymentNotes} WHERE organization_id = ${org} AND referencia = 'SPEI'`;
  await sql`UPDATE charge SET concept = ${text.concept} WHERE organization_id = ${org}`;

  // Se guardan otra vez tal cual, se acortan, pero no crecen.
  await must("editar propiedad", api(`/api/catalog/${productId}`, "PATCH", { name: text.productName, price: 260_000_000 }));
  await must("editar cotización", api(`/api/quotes/${quoteId}`, "PATCH", { notes: text.notes, items: [{ name: text.itemName, quantity: 1, unitPrice: 9_000_000_000 }, { name: "Trámite", quantity: 12, unitPrice: 150_000 }] }));
  await must("editar proyecto", api(`/api/projects/${projectId}`, "PATCH", { name: text.projectName, notas: text.projectNotes, prioridad: "alta" }));
  await must("editar paso", api(`/api/projects/${projectId}/steps/objetivos`, "PUT", { data: { objetivo: text.objetivo, meta: "2" } }));
  await must("editar tarea", api(`/api/projects/${projectId}/tasks/${taskId}`, "PATCH", { title: text.taskTitle, description: text.taskDescription, prioridad: "alta" }));
  await must("editar partida", api(`/api/projects/${projectId}/items/${itemId}`, "PATCH", { name: text.projectItem, description: text.projectItemDescription, quantity: 4 }));
  check("los documentos viejos se guardan sin acortarlos", true);
  await rejects("que un título viejo crezca más", `/api/catalog/${productId}`, "PATCH", { name: `${text.productName} más` });

  // ── Los PDF ──
  const day = new Date().toISOString().slice(0, 10);
  const year = Number(day.slice(0, 4));
  await checkPdf("cotizacion", `/api/quotes/${quoteId}/pdf`, { margin: 50, expected: [...old.itemName, ...old.notes, "$90,000,000.00"] });
  await checkPdf("proyecto", `/api/projects/${projectId}/pdf`, { margin: 50, expected: [
    ...old.projectName, ...old.projectNotes, ...old.projectItem, ...old.projectItemDescription, ...old.objetivo, ...old.taskTitle, ...old.taskDescription, "$4,938,271.56",
  ] });
  await checkPdf("oferta", `/api/ofertas/${offerId}/pdf`, { margin: 48, expected: [...old.productName, ...old.productDescription, ...old.offer] });
  await checkPdf("ficha", `/api/catalog/${productId}/ficha`, { margin: 40, expected: [...old.productName, ...old.productDescription, "Colonia", "notario"], forbidden: ["Latitud", "Longitud", "32.5014766", "-116.8568329"] });
  await checkPdf("balance", `/api/finances/balance?from=${year}-01-01&to=${year}-12-31&format=pdf`, { margin: 50, expected: [...old.expense, ...old.paymentNotes, ...old.concept, "Referencia", "CONSTRUCTORA-", "DESARROLLO"] });
  const campos = {
    COMPRADOR: words("comprador", 20).join(" "), CORREDORA: words("corredora", 20).join(" "), TESTIGO_UNO: words("testigo", 20).join(" "),
    DOMICILIO: words("domicilio", 40).join(" "), CLAUSULAS_ADICIONALES: words("clausula", 160).join(" "),
  };
  for (const template of ["corretaje", "colaboracion"]) {
    await checkPdf(`contrato-${template}`, "/api/contratos/pdf", {
      method: "POST", margin: 85, data: { campos, contactId, template, paperSize: "letter" },
      expected: Object.entries(campos).filter(([key]) => template === "corretaje" ? !["CORREDORA"].includes(key) : ["TESTIGO_UNO", "CLAUSULAS_ADICIONALES"].includes(key)).flatMap(([, value]) => value.split(" ")),
    });
  }
  // ── Pantalla: contador, tope al escribir y texto viejo intacto ──
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  try {
    for (const [device, viewport] of [["escritorio", { width: 1280, height: 900 }], ["celular", { width: 390, height: 844 }]]) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
      await context.addCookies([...jar].map(([name, value]) => ({ name, value, url: BASE })));
      const page = await context.newPage();
      await page.goto(`${BASE}/quotes`);
      await page.getByRole("button", { name: /nueva cotización/i }).first().click();
      const notes = page.locator("#quote-notes");
      await notes.click();
      await notes.fill("a".repeat(495));
      await notes.press("End");
      await page.keyboard.type("bbbbbbbbbb");
      check(`${device}: el campo deja de aceptar letras en el límite`, (await notes.inputValue()).length === 500, (await notes.inputValue()).length);
      check(`${device}: el contador lo muestra`, await page.getByText("500/500", { exact: true }).isVisible());
      const wide = await page.getByRole("dialog").evaluate((node) => [...node.querySelectorAll("*")]
        .filter((el) => el.getBoundingClientRect().right > node.getBoundingClientRect().right + 1)
        .map((el) => `${el.tagName}.${el.className}`));
      check(`${device}: nada se sale del diálogo`, wide.length === 0, wide);
      await page.screenshot({ path: join(OUT, `pantalla-cotizacion-${device}.png`) });

      await page.goto(`${BASE}/projects?projectId=${projectId}`);
      await page.getByRole("button", { name: /^editar/i }).first().click();
      const name = page.getByLabel(/^Nombre/).first();
      check(`${device}: el nombre viejo se abre completo`, (await name.inputValue()) === text.projectName, await name.inputValue());
      check(`${device}: avisa cuánto se pasa`, await page.getByText(/Pasa por \d+/).first().isVisible());
      await page.screenshot({ path: join(OUT, `pantalla-proyecto-${device}.png`) });

      await page.goto(`${BASE}/projects?projectId=${projectId}`);
      await page.getByRole("button", { name: "Ver PDF", exact: true }).first().click();
      const dialog = page.getByRole("dialog", { name: /^Vista previa de/ });
      const title = dialog.locator("span").first();
      const titleBox = await title.boundingBox();
      check(`${device}: el título de la vista previa se lee`, titleBox.width >= 120, titleBox);
      for (const label of ["Descargar", "Pestaña nueva"]) check(`${device}: botón ${label}`, await dialog.getByRole("link", { name: label }).isVisible());
      if (device === "celular") {
        await dialog.getByRole("img", { name: /^Página 1 de/ }).waitFor({ timeout: 20_000 });
        const sheet = await dialog.getByRole("img", { name: /^Página 1 de/ }).boundingBox();
        const box = await dialog.boundingBox();
        check("celular: la hoja completa cabe a lo ancho", sheet.x >= box.x && sheet.x + sheet.width <= box.x + box.width && sheet.width > box.width - 20, { sheet, box });
      } else {
        check("escritorio: conserva el visor del navegador", await dialog.locator("iframe").waitFor({ timeout: 20_000 }).then(() => true, () => false));
      }
      await page.screenshot({ path: join(OUT, `vista-previa-${device}.png`) });
      await dialog.getByRole("button", { name: "Cerrar vista previa" }).click();
      check(`${device}: la vista previa se cierra`, (await dialog.count()) === 0);
      await context.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  await sql.end();
}
console.log(`PDF en ${OUT}`);
console.log(failures ? `${failures} comprobaciones fallaron` : "Todo en verde");
process.exit(failures ? 1 : 0);

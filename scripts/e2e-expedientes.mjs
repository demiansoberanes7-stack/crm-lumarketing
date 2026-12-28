/** Regresión de expedientes contra la app real y una BD aislada.
 * DATABASE_URL debe apuntar a zorro_test. Ejercita el mismo flujo que la UI:
 * crear expediente → subir PDF → crear carpeta → subir dentro → eliminar.
 * También abre la pantalla para revisar el historial de archivos, en
 * computadora y en celular. SHOTS=<carpeta> guarda capturas.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";
import postgres from "postgres";

const base = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).pathname !== "/zorro_test") throw new Error("Esta prueba requiere la base aislada zorro_test");
const hostBase = new URL(base).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(hostBase) && process.env.E2E_ALLOW_REMOTE !== "1")
  throw new Error(`La prueba solo corre contra local (recibido: ${base})`);
const sql = postgres(process.env.DATABASE_URL, { max: 2 });
const suffix = Date.now().toString(36);
let cookie = "";
let checks = 0;

function check(name, condition) { assert.ok(condition, name); checks++; console.log(`OK ${name}`); }

async function api(path, method = "GET", body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: base, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) cookie = cookies.map((c) => c.split(";")[0]).join("; ");
  return { status: response.status, data: await response.json() };
}

async function subirPdf(ownerId, folder, nombre) {
  const form = new FormData();
  form.append("file", new Blob(["%PDF-1.4\n% expediente e2e\n"], { type: "application/pdf" }), nombre);
  form.append("scope", "expediente");
  form.append("ownerId", ownerId);
  form.append("folder", folder);
  const response = await fetch(`${base}/api/expedientes/documentos`, {
    method: "POST",
    headers: { origin: base, ...(cookie ? { cookie } : {}) },
    body: form,
  });
  return { status: response.status, data: await response.json() };
}

/** Archivos: todos los del expediente, con y sin carpeta, del más nuevo al más viejo. */
async function revisarHistorial(id, titulo) {
  const shots = process.env.SHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  // Fechas separadas, y uno subido por alguien que ya no está en el equipo.
  const orden = ["hermana.pdf", "vigente.pdf", "identificacion.pdf", "raiz.pdf"];
  for (const [dias, nombre] of orden.entries())
    await sql`UPDATE expediente_documento SET created_at = now() - ${`${dias} days`}::interval WHERE owner_id = ${id} AND name = ${nombre}`;
  const exMiembro = `usr_exmiembro_${suffix}`;
  await sql`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES (${exMiembro}, 'Exmiembro E2E', ${`${exMiembro}@e2e.test`}, false, now(), now())`;
  await sql`UPDATE expediente_documento SET uploaded_by = ${exMiembro} WHERE owner_id = ${id} AND name = 'raiz.pdf'`;
  const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
  try {
    const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
    for (const [equipo, opciones] of [["computadora", { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }], ["celular", iphone]]) {
      const context = await browser.newContext({ ...opciones, serviceWorkers: "block", locale: "es-MX" });
      context.setDefaultTimeout(30_000);
      await context.addCookies(cookie.split("; ").map((par) => ({ name: par.slice(0, par.indexOf("=")), value: par.slice(par.indexOf("=") + 1), url: base })));
      const page = await context.newPage();
      await page.goto(`${base}/expedientes`);
      await page.getByRole("button", { name: titulo }).first().click();
      const filas = page.locator("[data-expediente-archivo]");
      await filas.nth(3).waitFor();
      const textos = await filas.allInnerTexts();
      check(`${equipo}: el historial trae todos, del más reciente al más antiguo`, textos.length === 4 && orden.every((nombre, i) => textos[i].includes(nombre)));
      check(`${equipo}: cada archivo dice su carpeta`, ["AB1 / Notas", "Identificaciones / Vigentes", "Identificaciones", "Sin carpeta"].every((carpeta, i) => textos[i].includes(carpeta)));
      check(`${equipo}: dice quién lo subió`, textos[0].includes("Operador E2E") && textos[3].includes("Ya no está en el equipo"));
      check(`${equipo}: ya no dice «raíz»`, !/raíz/i.test(await page.locator("[data-expediente-abierto]").innerText()));
      check(`${equipo}: nada se sale de la pantalla`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (shots) {
        await page.getByRole("heading", { name: "Archivos", exact: true }).evaluate((titulo) => titulo.scrollIntoView({ block: "start" }));
        await page.screenshot({ path: `${shots}/historial-${equipo}.png` });
      }
      // Tocar los datos del renglón, no solo el nombre, abre el documento.
      await filas.first().getByText("AB1 / Notas").click({ force: true });
      await page.getByRole("dialog", { name: "Previsualización de hermana.pdf" }).waitFor();
      check(`${equipo}: tocar el renglón abre el documento`, true);
      await page.getByRole("button", { name: "Cerrar previsualización" }).click();
      await page.locator('[data-expediente-carpeta="Identificaciones"]').click();
      await page.getByRole("heading", { name: "Archivos en Identificaciones" }).waitFor();
      check(`${equipo}: dentro de una carpeta solo salen los suyos`, await filas.count() === 1 && (await filas.first().innerText()).includes("identificacion.pdf"));
      if (equipo === "celular") {
        // Con muchos archivos se recorta, para que el balance no quede lejos.
        for (let i = 1; i <= 5; i++) await subirPdf(id, "", `extra-${i}.pdf`);
        await page.reload();
        await page.getByRole("button", { name: titulo }).first().click();
        await page.getByRole("button", { name: "Ver los 9 archivos" }).waitFor();
        check("con más de ocho archivos salen los ocho más recientes", await filas.count() === 8);
        await page.getByRole("button", { name: "Ver los 9 archivos" }).click();
        await page.getByRole("button", { name: "Ver menos" }).waitFor();
        check("«Ver los 9 archivos» muestra todos", await filas.count() === 9);
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

try {
  let auth = await api("/api/auth/sign-in/email", "POST", { email: "e2e@zorro.test", password: "password-e2e-123" });
  if (auth.status !== 200) auth = await api("/api/auth/sign-up/email", "POST", { email: "e2e@zorro.test", password: "password-e2e-123", name: "Operador E2E" });
  check("login", auth.status === 200);

  let [membership] = await sql`SELECT organization_id FROM member WHERE user_id = ${auth.data.user.id} LIMIT 1`;
  if (!membership) {
    const [fixtureOrg] = await sql`SELECT id FROM organization ORDER BY created_at, id LIMIT 1`;
    if (!fixtureOrg) throw new Error("zorro_test necesita una organización de fixture");
    await sql`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${`e2e_expedientes_member_${suffix}`}, ${fixtureOrg.id}, ${auth.data.user.id}, 'owner', now())
      ON CONFLICT DO NOTHING`;
    auth = await api("/api/auth/sign-in/email", "POST", { email: "e2e@zorro.test", password: "password-e2e-123" });
    [membership] = await sql`SELECT organization_id FROM member WHERE user_id = ${auth.data.user.id} LIMIT 1`;
    check("sesión con organización asignada", auth.status === 200 && !!membership);
  }
  check("usuario E2E tiene organización", !!membership);

  const titulo = `Expediente E2E ${suffix}`;
  const creado = await api("/api/expedientes", "POST", { title: titulo });
  check("crear expediente desde el botón Nuevo", creado.status === 201);
  const id = creado.data.id;
  const listado = await api("/api/expedientes");
  check("el expediente aparece en el listado lateral", listado.data.dossiers.some((d) => d.id === id && d.title === titulo));

  const raiz = await subirPdf(id, "", "raiz.pdf");
  check("subir PDF a la raíz sin elegir destino", raiz.status === 201);
  let docs = (await api(`/api/expedientes/documentos?scope=expediente&ownerId=${id}`)).data.documents;
  check("el PDF quedó en la raíz", docs.some((d) => d.id === raiz.data.documentId && d.folder === ""));

  const carpeta = await api("/api/expedientes/carpetas", "POST", { scope: "expediente", ownerId: id, name: "Identificaciones" });
  check("crear carpeta en la raíz", carpeta.status === 201);
  const path = carpeta.data.folder.path;
  const dentro = await subirPdf(id, path, "identificacion.pdf");
  check("subir PDF dentro de la carpeta actual", dentro.status === 201);
  docs = (await api(`/api/expedientes/documentos?scope=expediente&ownerId=${id}`)).data.documents;
  check("el PDF quedó dentro de la carpeta", docs.some((d) => d.id === dentro.data.documentId && d.folder === path));

  const sub = await api("/api/expedientes/carpetas", "POST", { scope: "expediente", ownerId: id, name: "Vigentes", parentPath: path });
  const enSub = await subirPdf(id, sub.data.folder.path, "vigente.pdf");
  // «_» es comodín en LIKE: borrar «A_1» no debe tocar «AB1».
  const comodin = await api("/api/expedientes/carpetas", "POST", { scope: "expediente", ownerId: id, name: "A_1" });
  await api("/api/expedientes/carpetas", "POST", { scope: "expediente", ownerId: id, name: "AB1" });
  await api("/api/expedientes/carpetas", "POST", { scope: "expediente", ownerId: id, name: "Notas", parentPath: "AB1" });
  const enHermana = await subirPdf(id, "AB1/Notas", "hermana.pdf");
  await api(`/api/expedientes/carpetas?scope=expediente&ownerId=${id}&folderId=${comodin.data.folder.id}`, "DELETE");
  const carpetas = (await api(`/api/expedientes/carpetas?scope=expediente&ownerId=${id}`)).data.folders.map((folder) => folder.path);
  docs = (await api(`/api/expedientes/documentos?scope=expediente&ownerId=${id}`)).data.documents;
  check("borrar una carpeta no toca otra de nombre parecido", !carpetas.includes("A_1") && carpetas.includes("AB1/Notas") && docs.some((d) => d.id === enHermana.data.documentId && d.folder === "AB1/Notas"));

  await revisarHistorial(id, titulo);

  const borrada = await api(`/api/expedientes/carpetas?scope=expediente&ownerId=${id}&folderId=${carpeta.data.folder.id}`, "DELETE");
  check("eliminar carpeta", borrada.status === 200);
  docs = (await api(`/api/expedientes/documentos?scope=expediente&ownerId=${id}`)).data.documents;
  check("sus documentos vuelven a la raíz", docs.some((d) => d.id === dentro.data.documentId && d.folder === ""));
  check("los de sus subcarpetas también", docs.some((d) => d.id === enSub.data.documentId && d.folder === ""));

  for (const doc of docs) {
    const res = await api(`/api/expedientes/documentos/${doc.id}`, "DELETE");
    check(`eliminar documento ${doc.name}`, res.status === 200);
  }
  const fin = await api(`/api/expedientes/${id}`, "DELETE");
  check("eliminar expediente", fin.status === 200);
  const vacio = await api("/api/expedientes");
  check("el expediente desaparece del listado", !vacio.data.dossiers.some((d) => d.id === id));

  console.log(`Expedientes E2E: ${checks} comprobaciones correctas`);
} finally {
  await sql.end();
}

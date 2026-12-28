/**
 * E2E de limpiar fotos con una IA simulada en PHOTO_AI_PORT (4013). La app debe
 * apuntar OPENROUTER_BASE_URL a http://127.0.0.1:4013/llm y llevar
 * FUNCIONES_NUEVAS=todas. Comprueba que ninguna foto quede en disco ni en la base.
 */
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { readFileSync, readdirSync, statSync } from "node:fs";
import sharp from "sharp";
import { unzipSync } from "fflate";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-fotos solo puede ejecutarse contra localhost y una base local");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const sql = postgres(DB, { max: 1, onnotice: () => undefined });
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});

async function person(email, options = {}) {
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", ...options });
  context.setDefaultTimeout(20_000);
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
    return { status: res.status(), json: await res.json().catch(() => null) };
  };
  const must = async (...args) => {
    const res = await call(...args);
    if (res.status >= 400) throw new Error(`${args[1] ?? "GET"} ${args[0]}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  return { context, call, must, email };
}

const asked = [];
let answers = [];
const ai = createServer((req, res) => {
  if (req.method === "GET") return res.end("{}");
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", async () => {
    const body = JSON.parse(Buffer.concat(chunks).toString());
    asked.push(body);
    const status = answers.shift() ?? 200;
    if (status === "tarda") return setTimeout(() => res.end("{}"), 60_000).unref();
    res.statusCode = status;
    if (status !== 200) return res.end(JSON.stringify({ error: { message: status === 404 ? "No endpoints found matching your data policy" : "busy" } }));
    const image = await sharp({ create: { width: 1184, height: 880, channels: 3, background: "#3366cc" } }).png().toBuffer();
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ data: [{ b64_json: image.toString("base64"), media_type: "image/png" }], usage: { cost: 0.045 } }));
  });
});
await new Promise((resolve) => ai.listen(Number(process.env.PHOTO_AI_PORT ?? 4013), "127.0.0.1", resolve));
/** Archivos de imagen que aparecieron en disco desde que empezó la prueba. */
const since = Date.now();
function newImages(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile()).map((entry) => `${entry.parentPath}/${entry.name}`)
      .filter((file) => { try { return statSync(file).mtimeMs >= since && /^(\xFF\xD8|\x89PNG|PK)/.test(readFileSync(file).subarray(0, 4).toString("latin1")); } catch { return false; } });
  } catch { return []; }
}

try {
  const owner = await person(`dueno-fot-${run}@e2e.test`, { ...devices["iPhone 13"], acceptDownloads: true });
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name: "Dueña Fotos" });
  await owner.call("/api/auth/organization", "POST", { name: `Fotos ${run}` });
  await owner.must("/api/settings/ai", "PUT", { token: "clave-simulada-123" });
  // Con ubicación dentro, como sale de un teléfono.
  const photo = (width, height) => sharp({ create: { width, height, channels: 3, background: "#884422" } }).withExif({ IFD0: { Copyright: "SECRETO-GPS" } }).jpeg().toBuffer();
  const file = async (name, width = 1600, height = 1200) => ({ name, mimeType: "image/jpeg", buffer: await photo(width, height) });

  const anon = await browser.newContext();
  check("sin sesión no se usa", (await anon.request.post(`${BASE}/api/photo-ai?arreglos=luz`, { headers: { origin: BASE, "content-type": "image/jpeg" }, data: await photo(10, 10) })).status() === 401);
  const raw = (data, type = "image/jpeg", fixes = "luz") => owner.context.request.post(`${BASE}/api/photo-ai?arreglos=${fixes}`, { headers: { origin: BASE, "content-type": type }, data });
  check("no acepta otros archivos ni arreglos inventados", (await raw("hola", "text/plain")).status() === 415 && (await raw(await photo(10, 10), "image/jpeg", "derrumbar")).status() === 422);
  check("más de 15 MB se rechaza", (await raw(Buffer.alloc(16 * 1024 * 1024))).status() === 413);
  check("un archivo disfrazado de foto se explica", (await (await raw(Buffer.from("no soy foto"))).json()).error?.includes("No se pudo leer"));
  check("nada de eso llegó a la IA", asked.length === 0);

  const page = await owner.context.newPage();
  await page.goto("/fotos");
  const input = page.locator('input[type="file"]');
  // Hasta que la pantalla responde, elegir un archivo no hace nada.
  for (let i = 0; i < 10 && !(await page.getByText("1 fotografía cargada.").isVisible()); i++) { await input.setInputFiles([]); await input.setInputFiles(await file("sala.jpg")); await page.waitForTimeout(1000); }
  let download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Limpiar y descargar" }).click();
  let got = await download;
  const single = readFileSync(await got.path());
  const meta = await sharp(single).metadata();
  check("una foto se descarga sola, con nombre claro", got.suggestedFilename() === "sala_limpia.jpg", got.suggestedFilename());
  check("conserva el tamaño original", meta.width === 1600 && meta.height === 1200, meta);
  check("pide a la IA que no guarde ni aprenda", asked[0].provider?.zdr === true && asked[0].provider?.data_collection === "deny", asked[0].provider);
  check("no manda la ubicación del teléfono", !Buffer.from(asked[0].input_references[0].image_url.url.split(",")[1], "base64").includes("SECRETO-GPS") && !single.includes("SECRETO-GPS"));
  check("pide buena resolución y respeta la forma", asked[0].model === "krea/k3-edit" && asked[0].resolution === "2K" && !("aspect_ratio" in asked[0]), [asked[0].model, asked[0].resolution]);
  check("prohíbe esconder daños", asked[0].prompt.includes("Never hide or repair damage"));
  await page.getByText("¡Tus fotografías están listas!").waitFor();
  download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Volver a descargar" }).click();
  check("se puede volver a descargar", (await download).suggestedFilename() === "sala_limpia.jpg");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/fotos-lista.png` });
  await page.getByRole("button", { name: "Ya las tengo, borrar" }).click();
  await page.getByText("no guardó ninguna copia").waitFor();
  check("al borrar ya no hay nada en pantalla", (await page.locator("[data-photo]").count()) === 0);

  await input.setInputFiles([await file("cocina.jpg", 1200, 1600), await file("cocina.jpg"), await file("fachada.jpg")]);
  await page.getByLabel("Nombre para el archivo").fill("Casa del Ángel #3");
  answers = [503];
  download = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("button", { name: "Limpiar y descargar" }).click();
  got = await download;
  const files = unzipSync(readFileSync(await got.path()));
  check("varias bajan en un ZIP con nombres claros", got.suggestedFilename() === "Casa_del_Angel_3_Fotografias_Limpias.zip" && Object.keys(files).sort().join() === "cocina_2_limpia.jpg,cocina_limpia.jpg,fachada_limpia.jpg", [got.suggestedFilename(), Object.keys(files)]);
  check("reintenta sola si la IA estaba ocupada", asked.length === 5, asked.length);
  await page.getByRole("button", { name: "Ya las tengo, borrar" }).click();

  await input.setInputFiles(await file("recamara.jpg"));
  answers = [404];
  await page.getByRole("button", { name: "Limpiar y descargar" }).click();
  await page.getByText("sin conservar las fotos").waitFor();
  check("si el modelo guarda fotos, no se usa y lo dice", true);
  answers = ["tarda"];
  await page.getByRole("button", { name: "Reintentar las que faltan" }).click();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await page.locator('[data-photo-stage="elegir"]').waitFor();
  check("se puede cancelar", true);
  check("no se sale de la pantalla", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  const found = ["/tmp/crm-media", ".next/cache", "public"].flatMap(newImages);
  check("no quedó ninguna foto en disco", found.length === 0, found);
  const tables = await sql`select table_name, column_name from information_schema.columns where table_schema = 'public' and data_type in ('text', 'character varying', 'jsonb', 'bytea')`;
  const leaks = [];
  for (const { table_name, column_name } of tables) {
    const [row] = await sql.unsafe(`select count(*)::int as n from "${table_name}" where "${column_name}"::text ~ '(sala|cocina|fachada|recamara)(_[0-9]+)?(_limpia)?\\.jpg|^/9j/|^iVBOR|data:image/jpeg;base64'`);
    if (row.n) leaks.push(`${table_name}.${column_name}`);
  }
  check("ni fotos ni sus nombres en la base", leaks.length === 0, leaks);
} catch (error) {
  check("la prueba terminó", false, String(error?.stack ?? error));
} finally {
  await browser.close();
  await sql.end();
  ai.close();
  ai.closeAllConnections();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

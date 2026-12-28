/**
 * E2E de limpiar fotos: la luz y el borrado corren en el navegador. Comprueba
 * que quite lo marcado, que respete lo demás y que ninguna foto salga del aparato.
 * La app debe correr en localhost con ALLOW_SIGNUP=true y FUNCIONES_NUEVAS=todas.
 */
import { mkdirSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { unzipSync } from "fflate";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(BASE).hostname)) throw new Error("e2e-fotos solo puede ejecutarse contra localhost");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const run = Date.now().toString(36);
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
/** Una pared con piso y una bola roja: lo que se va a quitar. Oscura, como un cuarto sin luz. */
const room = (width = 1600, height = 1200) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1200" width="${width}" height="${height}"><rect width="1600" height="1200" fill="#7d776c"/><rect y="760" width="1600" height="440" fill="#5a412c"/><rect x="180" y="180" width="420" height="340" fill="#8fa9bd"/><circle cx="1200" cy="900" r="120" fill="#c01020"/></svg>`))
  .withExif({ IFD0: { Copyright: "SECRETO-GPS" } }).jpeg().toBuffer();
const file = async (name, ...size) => ({ name, mimeType: "image/jpeg", buffer: await room(...size) });
const colorAt = async (image, x, y) => { const { width, height } = await sharp(image).metadata(); return [...await sharp(image).extract({ left: Math.round(x * width) - 4, top: Math.round(y * height) - 4, width: 8, height: 8 }).resize(1, 1).removeAlpha().raw().toBuffer()]; };

try {
  const context = await browser.newContext({ ...devices["iPhone 13"], baseURL: BASE, locale: "es-MX", serviceWorkers: "block", acceptDownloads: true });
  context.setDefaultTimeout(30_000);
  const post = (path, data) => context.request.post(BASE + path, { headers: { origin: BASE }, data });
  await post("/api/auth/sign-up/email", { email: `fotos-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña Fotos" });
  await post("/api/auth/organization", { name: `Fotos ${run}` });
  const page = await context.newPage();
  const errors = [], sent = [], outside = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).host !== new URL(BASE).host) outside.push(request.url());
    if (request.method() !== "GET" && (request.postDataBuffer()?.length ?? 0) > 5_000) sent.push(request.url());
  });
  await page.goto("/fotos");
  const input = page.locator('input[type="file"]');
  // Hasta que la pantalla responde, elegir un archivo no hace nada.
  for (let i = 0; i < 10 && (await page.locator("[data-photo]").count()) === 0; i++) { await input.setInputFiles([]); await input.setInputFiles(await file("sala.jpg")); await page.waitForTimeout(1500); }
  await page.locator("[data-photo]").waitFor();
  const save = async () => { const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar", exact: true }).tap()]); return { name: download.suggestedFilename(), data: readFileSync(await download.path()) }; };

  const lit = await save();
  const original = await room();
  const meta = await sharp(lit.data).metadata();
  check("conserva el tamaño y da un nombre claro", lit.name === "sala_limpia.jpg" && meta.width === 1600 && meta.height === 1200, [lit.name, meta.width, meta.height]);
  const wall = [await colorAt(original, 0.6, 0.2), await colorAt(lit.data, 0.6, 0.2)];
  check("mejora la luz sola al agregarla", wall[1][0] > wall[0][0] + 15, wall);
  check("no conserva la ubicación del teléfono", !lit.data.includes("SECRETO-GPS"));

  await page.getByRole("button", { name: "Quitar objetos de sala.jpg" }).tap();
  const canvas = page.getByLabel("Foto para marcar");
  await canvas.waitFor();
  await page.waitForTimeout(500);
  check("sin marcar no hay nada que quitar", await page.getByRole("button", { name: "Quitar lo marcado" }).isDisabled());
  const box = await canvas.boundingBox();
  const at = (x, y) => [box.x + x * box.width, box.y + y * box.height];
  const cover = async () => { for (const y of [0.67, 0.73, 0.79, 0.84]) { await page.mouse.move(...at(0.66, y)); await page.mouse.down(); await page.mouse.move(...at(0.84, y), { steps: 6 }); await page.mouse.up(); } };
  /** Color del lienzo: la marca se ve rosa encima de la foto. */
  const seen = (x, y) => canvas.evaluate((node, [px, py]) => [...node.getContext("2d").getImageData(Math.round(px * node.width), Math.round(py * node.height), 1, 1).data].slice(0, 3), [x, y]);
  const idle = () => page.locator('[data-photo-editor="lista"]').waitFor({ timeout: 90_000 });
  const clean = [await seen(0.75, 0.66), await seen(0.6, 0.9), await seen(0.5, 0.2)];
  // Un solo trazo corto: la IA debe marcar la bola completa y nada más.
  await page.mouse.move(...at(0.72, 0.75)); await page.mouse.down(); await page.mouse.move(...at(0.78, 0.76), { steps: 6 }); await page.mouse.up();
  await page.getByRole("button", { name: "Quitar lo marcado" }).and(page.locator(":enabled")).waitFor({ timeout: 90_000 });
  await idle();
  const cut = [await seen(0.75, 0.66), await seen(0.6, 0.9), await seen(0.5, 0.2)];
  const moved = (a, b) => a.some((value, k) => Math.abs(value - b[k]) > 6);
  check("un trazo marca el objeto completo", moved(clean[0], cut[0]), [clean[0], cut[0]]);
  check("y no marca lo de alrededor", !moved(clean[1], cut[1]) && !moved(clean[2], cut[2]), [clean, cut]);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/fotos-marcar.png` });
  check("el editor cabe en el teléfono", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const started = Date.now();
  await page.getByRole("button", { name: "Quitar lo marcado" }).tap();
  await page.locator('[data-photo-editor="lista"]').waitFor({ timeout: 90_000 });
  await page.getByRole("button", { name: "Deshacer" }).and(page.locator(":enabled")).waitFor({ timeout: 90_000 });
  console.log(`     (tardó ${Date.now() - started} ms)`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/fotos-quitado.png` });
  await page.getByRole("button", { name: "Otra versión" }).tap();
  await page.locator('[data-photo-editor="trabajando"]').waitFor();
  await idle();
  check("se puede pedir otra versión sin volver a marcar", (await page.getByRole("alert").filter({ hasText: "No se pudo" }).count()) === 0 && await page.getByRole("button", { name: "Otra versión" }).isEnabled());
  await page.getByRole("button", { name: "Listo" }).tap();
  await page.locator('[data-photo="editada"]').waitFor();
  const erased = await save();
  const ball = [await colorAt(lit.data, 0.75, 0.75), await colorAt(erased.data, 0.75, 0.75)];
  check("la bola roja ya no está", ball[0][0] - ball[0][1] > 100 && ball[1][0] - ball[1][1] < 60, ball);
  const pane = [await colorAt(lit.data, 0.25, 0.3), await colorAt(erased.data, 0.25, 0.3)];
  check("lo que no se marcó queda igual", pane[0].every((value, k) => Math.abs(value - pane[1][k]) < 12), pane);

  await page.getByRole("button", { name: "Quitar objetos de sala.jpg" }).tap();
  await canvas.waitFor();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "A mano" }).tap();
  await page.getByLabel("Grosor").fill("14");
  await cover();
  await page.getByRole("button", { name: "Desmarcar" }).tap();
  await cover();
  await page.getByRole("button", { name: "A mano" }).tap();
  await cover();
  await page.getByRole("button", { name: "Quitar lo marcado" }).tap();
  await page.getByRole("button", { name: "Deshacer" }).and(page.locator(":enabled")).waitFor({ timeout: 90_000 });
  await page.getByRole("button", { name: "Deshacer" }).tap();
  check("se puede deshacer", await page.getByRole("button", { name: "Deshacer" }).isDisabled());
  await page.getByRole("button", { name: "Listo" }).tap();
  await page.locator('[data-photo-stage="lista"]').waitFor();
  // Luz y color: la vista previa cambia, el antes se ve al presionar y lo guardado llega a la foto.
  await page.getByRole("button", { name: "Ajustar luz y color de sala.jpg" }).tap();
  const preview = page.getByLabel("Vista previa");
  await preview.waitFor();
  await page.waitForTimeout(700);
  const shade = () => preview.evaluate((node) => [...node.getContext("2d").getImageData(Math.round(node.width * 0.6), Math.round(node.height * 0.2), 1, 1).data].slice(0, 3));
  const auto = await shade();
  await page.getByLabel("Exposición").fill("-60");
  await page.waitForTimeout(400);
  const darker = await shade();
  check("la exposición cambia la vista previa", darker[0] < auto[0] - 20, [auto, darker]);
  await page.getByRole("tab", { name: "Color" }).tap();
  await page.getByLabel("Frío o cálido").fill("80");
  await page.waitForTimeout(400);
  const warm = await shade();
  check("el tono cálido sube el rojo y baja el azul", warm[0] - warm[2] > darker[0] - darker[2] + 12, [darker, warm]);
  check("los ajustes caben en el teléfono", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/fotos-ajustes.png` });
  await page.getByRole("button", { name: "Guardar", exact: true }).tap();
  await page.locator('[data-photo-stage="lista"]').waitFor();
  const adjusted = await colorAt((await save()).data, 0.6, 0.2);
  check("la foto final sale como la vista previa", adjusted.every((value, k) => Math.abs(value - warm[k]) < 12), [adjusted, warm]);
  await page.getByRole("button", { name: "Ajustar luz y color de sala.jpg" }).tap();
  await page.getByRole("button", { name: "Restablecer" }).tap();
  await page.getByRole("button", { name: "Guardar", exact: true }).tap();
  await page.locator('[data-photo-stage="lista"]').waitFor();
  await page.getByLabel("Mejora automática").tap();
  await page.locator('[data-photo-stage="lista"]').waitFor();
  const plain = await colorAt((await save()).data, 0.6, 0.2);
  check("la mejora de luz se puede quitar", Math.abs(plain[0] - wall[0][0]) < 8, [plain, wall[0]]);

  await input.setInputFiles([await file("cocina.jpg", 1200, 900), await file("cocina.jpg"), { name: "nota.txt", mimeType: "text/plain", buffer: Buffer.from("hola") }]);
  await page.getByText("Una foto no se agregó").waitFor();
  await page.getByLabel("Nombre para el archivo").fill("Casa del Ángel #3");
  const zip = await save();
  check("varias bajan en un ZIP con nombres claros", zip.name === "Casa_del_Angel_3_Fotografias_Limpias.zip" && Object.keys(unzipSync(zip.data)).sort().join() === "cocina_2_limpia.jpg,cocina_limpia.jpg,sala_limpia.jpg", [zip.name, Object.keys(unzipSync(zip.data))]);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/fotos-lista.png` });
  check("ninguna foto salió del aparato", sent.length === 0 && outside.length === 0, [sent, outside]);
  check("ya no existe la ruta que las mandaba a una IA de paga", (await post("/api/photo-ai?arreglos=luz", "x")).status() === 404);
  check("sin errores en la página", errors.length === 0, errors);
} catch (error) {
  check("la prueba terminó", false, String(error?.stack ?? error));
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

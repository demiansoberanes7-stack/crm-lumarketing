/**
 * Respaldos externos de punta a punta. Guion: tests/e2e/us-respaldos.md
 *
 * Requiere una BD de pruebas VACÍA, otra BD vacía en E2E_STAGING_DATABASE_URL, los
 * GOOGLE_*_BASE_URL apuntando a /api/dev/drive-mock y pg_dump en el PATH de la app
 * y de este guion. SCREENSHOT_DIR guarda capturas del panel.
 */
import { aceptarConfirmaciones } from "./lib/confirmaciones.mjs";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
const STAGING = process.env.E2E_STAGING_DATABASE_URL;
const local = new Set(["localhost", "127.0.0.1", "[::1]"]);
if (!STAGING || ![BASE, process.env.DATABASE_URL, STAGING].every((url) => local.has(new URL(url).hostname))) {
  throw new Error("e2e-backups solo puede ejecutarse contra localhost y necesita E2E_STAGING_DATABASE_URL");
}

let failures = 0;
function check(name, ok, details) {
  if (!ok) failures++;
  console.log(`${ok ? "  OK  " : "  FAIL"} ${name}${ok || details === undefined ? "" : ` — ${JSON.stringify(details)}`}`);
}

const mock = (path, body) =>
  fetch(`${BASE}/api/dev/drive-mock/${path}`, body && { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}
);
const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });
const page = await context.newPage();
page.on("dialog", (dialog) => void dialog.accept("RESTAURAR_STAGING"));
await aceptarConfirmaciones(page);

async function call(path, method = "GET", data) {
  const response = await context.request.fetch(`${BASE}${path}`, { method, data, headers: { origin: BASE } });
  return { status: response.status(), json: await response.json().catch(() => null) };
}
const backups = (data) => call("/api/admin/backups", data ? "POST" : "GET", data);
const panel = page.locator("section", { has: page.locator("#admin-backups-title") }).last();

async function shot(name) {
  if (process.env.SCREENSHOT_DIR) await panel.screenshot({ path: `${process.env.SCREENSHOT_DIR}/${name}.png` });
}
/** Espera a que termine el trabajo más reciente. */
async function settled() {
  for (let i = 0; i < 60; i++) {
    const { json } = await backups();
    const [job] = json.jobs;
    if (job && !["queued", "running"].includes(job.status)) return { job, run: json.runs[0] };
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("El trabajo de respaldo no terminó");
}
const runner = () => spawnSync("pnpm", ["-s", "backup:run"], {
  encoding: "utf8",
  // Como en GitHub: sin las variables de la app salvo las dos que necesita.
  env: Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    ["PATH", "HOME", "DATABASE_URL", "ENCRYPTION_KEY"].includes(key) || /^GOOGLE_.*_BASE_URL$/.test(key))),
});

const production = postgres(process.env.DATABASE_URL, { max: 1 });
const staging = postgres(STAGING, { max: 1, onnotice: () => {} });

try {
  const signUp = await call("/api/auth/sign-up/email", "POST", { email: "e2e@zorro.test", password: "password-e2e-123", name: "E2E" });
  if (signUp.status !== 200) throw new Error(`Sin sesión: ${JSON.stringify(signUp)}`);
  for (const name of ["Ana Respaldo", "Beto Respaldo"]) {
    const made = await call("/api/contacts", "POST", { name, phone: name.startsWith("Ana") ? "+5215550000001" : "+5215550000002" });
    if (made.status >= 300) throw new Error(`No se creó el contacto: ${JSON.stringify(made)}`);
  }

  // — Conexión, como la haría quien opera la instancia —
  const refused = await backups({ action: "create_backup" });
  check("sin conexión no se encola un respaldo", refused.status === 422, refused);

  await page.goto(`${BASE}/settings/performance`);
  await panel.getByText("hoy no se está haciendo ningún respaldo").waitFor();
  await shot("1-sin-conexion");
  await panel.getByLabel("ID de cliente").fill("123-abc.apps.googleusercontent.com");
  await panel.getByLabel("Secreto del cliente").fill("secreto-de-mentira");
  await panel.getByRole("button", { name: "Conectar con Google" }).click();
  await panel.getByText("Google Drive conectado.").waitFor();
  await shot("2-conectado");
  check("la URL queda limpia al volver de Google", !page.url().includes("respaldo="), page.url());
  let drive = await mock("_state");
  check("crea la carpeta y la hoja dentro de ella", drive.files.length === 2 && drive.files[1].parents[0] === drive.files[0].id, drive.files);

  const overview = JSON.stringify((await backups()).json);
  check("la API no expone secretos", !overview.includes("secreto-de-mentira") && !overview.includes("refresh"));
  const forged = await context.request.get(`${BASE}/api/admin/backups/oauth/callback?code=x&state=ajeno`, { maxRedirects: 0 });
  check("un retorno falsificado no cambia la conexión", forged.status() === 302 && decodeURIComponent(forged.headers().location).includes("venció"));

  // — Respaldo y recuperación —
  const sameDb = await backups({ action: "save_settings", retentionDays: 30, enabled: true, stagingDatabaseUrl: process.env.DATABASE_URL });
  check("rechaza producción como base de pruebas", sameDb.status === 422, sameDb);
  await panel.getByLabel(/Base de pruebas/).fill(STAGING);
  await panel.getByRole("button", { name: "Guardar ajustes" }).click();
  await panel.getByText("Ajustes guardados.").waitFor();

  await panel.getByRole("button", { name: "Crear respaldo ahora" }).click();
  const backup = await settled();
  check("el respaldo se sube y se verifica", backup.run.status === "verified", backup);
  drive = await mock("_state");
  const uploaded = drive.files.find((file) => file.name.startsWith("crm-backup-"));
  check("Drive recibe el archivo completo", uploaded?.bytes === backup.run.ciphertextBytes, uploaded);
  check("Sheets registra encabezado y copia", drive.rows.length === 2 && drive.rows[1][0] === backup.run.id, drive.rows);

  await page.reload();
  await panel.getByRole("button", { name: "Ensayar recuperación" }).click();
  await panel.getByText("Prueba de restauración encolada").waitFor();
  const restore = await settled();
  check("la restauración termina bien", restore.job.status === "succeeded", restore.job);
  const tables = await production`select table_schema || '.' || table_name as name from information_schema.tables
    where table_schema in ('public', 'drizzle') and table_type = 'BASE TABLE' and table_name not like 'saas_backup%'
      and table_name not in ('instance_admin_audit', 'diagnostic_event', 'rate_limit_bucket') order by 1`;
  const different = [];
  for (const { name } of tables) {
    const query = `select count(*)::int as n from ${name.split(".").map((part) => `"${part}"`).join(".")}`;
    const [[a], [b]] = await Promise.all([production.unsafe(query), staging.unsafe(query).catch(() => [{ n: "falta" }])]);
    if (a.n !== b.n) different.push({ name, original: a.n, restaurada: b.n });
  }
  check(`las ${tables.length} tablas recuperadas tienen las mismas filas`, tables.length > 100 && !different.length, different);
  const contacts = await staging`select name from contact order by name`;
  check("los contactos recuperados son los originales", contacts.map((c) => c.name).join() === "Ana Respaldo,Beto Respaldo", contacts);
  await page.reload();
  await panel.getByText("Recuperación probada").first().waitFor();
  await shot("3-recuperado");

  // — Ejecutor externo —
  await production`update saas_backup_config set last_daily_at = null`;
  const pass = runner();
  check("el ejecutor externo hace el respaldo diario", pass.status === 0 && pass.stdout.includes("procesados: 1"), pass);
  const again = runner();
  check("no lo repite el mismo día", again.status === 0 && again.stdout.includes("procesados: 0"), again);

  // — Camino infeliz —
  await mock("_control", { revoked: true });
  await backups({ action: "create_backup" });
  const revoked = await settled();
  check("sin permiso, el fallo pide reconectar", revoked.job.status === "failed" && /Vuelve a conectar/.test(revoked.job.failureMessage), revoked.job);
  await production`update saas_backup_config set last_daily_at = null`;
  const red = runner();
  check("el ejecutor externo termina en rojo y no filtra detalles", red.status === 1 && !`${red.stdout}${red.stderr}`.includes("postgres://"), red);
  const retry = runner();
  check("tras un fallo no insiste de inmediato", retry.stdout.includes("procesados: 0"), retry);

  await mock("_control", { revoked: false });
  await page.reload();
  await panel.getByText("Volver a conectar").click();
  await panel.getByLabel("Secreto del cliente").fill("secreto-de-mentira");
  await panel.getByRole("button", { name: "Conectar con Google" }).click();
  await panel.getByText("Google Drive conectado.").waitFor();
  const folders = (await mock("_state")).files.filter((file) => file.mimeType.endsWith("folder"));
  check("reconectar reutiliza la misma carpeta", folders.length === 1, folders);
} finally {
  await Promise.all([browser.close(), production.end(), staging.end()]);
}

console.log(failures ? `\n${failures} comprobaciones fallaron` : "\nRespaldos: todo en verde");
process.exit(failures ? 1 : 0);

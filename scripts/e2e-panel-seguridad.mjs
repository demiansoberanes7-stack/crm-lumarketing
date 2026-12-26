/**
 * E2E del panel de Seguridad y los documentos legales: solo los ve quien opera la
 * instancia, el historial distingue lo nuevo de lo resuelto y una caída de osv.dev
 * no borra nada.
 *
 * Levanta su propio osv.dev simulado: la app debe correr en localhost con
 * OSV_BASE_URL=http://127.0.0.1:4012 y DATABASE_URL en el entorno.
 */
import { createServer } from "node:http";
import { chromium, devices } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-panel-seguridad solo puede ejecutarse contra localhost");
let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
};

let mode = "vulnerable";
let asked = [];
const osv = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    if (mode === "caida") { res.statusCode = 503; res.end("{}"); return; }
    if (req.url === "/v1/querybatch") {
      asked = JSON.parse(body).queries;
      res.end(JSON.stringify({ results: asked.map((q) => (mode === "vulnerable" && q.package.name === "next" ? { vulns: [{ id: "GHSA-prueba-1" }] } : {})) }));
      return;
    }
    res.end(JSON.stringify({ id: "GHSA-prueba-1", summary: "Fallo de prueba", database_specific: { severity: "HIGH" },
      affected: [{ package: { name: "next", ecosystem: "npm" }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }, { fixed: "99.0.1" }] }] }] }));
  });
});
await new Promise((resolve) => osv.listen(4012, "127.0.0.1", resolve));

const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});
const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
async function person(name) {
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: BASE, locale: "es-MX", ...iphone });
  context.setDefaultTimeout(20_000);
  const post = (path, data) => context.request.post(path, { headers: { origin: BASE }, data });
  const res = await post("/api/auth/sign-up/email", { email: `${name}-${run}@e2e.test`, password: PASSWORD, name });
  if (!res.ok()) throw new Error(`alta ${name}: ${res.status()}`);
  await post("/api/auth/organization", { name: `${name} ${run}` });
  return { context, post, email: `${name}-${run}@e2e.test` };
}
const shot = (page, name) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: false }) : null);

try {
  const client = await person("cliente");
  const operator = await person("operador");
  // Opera la instancia quien es dueño del negocio más antiguo.
  await sql`update organization set created_at = '2000-01-01' where id = (select m.organization_id from member m join "user" u on u.id = m.user_id where u.email = ${operator.email})`;

  const denied = await client.context.request.get("/api/admin/security");
  const deniedScan = await client.post("/api/admin/security", {});
  const page = await client.context.newPage();
  await page.goto("/settings/business");
  check("un negocio cliente no ve la pestaña ni el informe", denied.status() === 403 && deniedScan.status() === 403 && (await page.goto("/settings/diagnostics")).ok() && (await page.locator('[data-settings-tab="Diagnóstico"]').count()) === 1 && (await page.locator('[data-settings-tab="Seguridad"]').count()) === 0);
  check("ni los borradores legales", (await page.goto("/legal/terminos")).status() === 404);

  const panel = await operator.context.newPage();
  const errors = [];
  panel.on("pageerror", (error) => errors.push(error.message));
  await panel.goto("/settings/security");
  await panel.getByText("1 vulnerabilidad conocida por resolver").waitFor();
  check("al abrir revisa sola y enseña lo encontrado", true);
  const text = await panel.locator("[data-security-panel]").innerText();
  check("dice la gravedad y a qué versión actualizar", text.includes("Alta") && /Actualizar next de \S+ a 99\.0\.1/.test(text), text.slice(0, 500));
  check("solo envía nombres y versiones de librerías", asked.length > 100 && asked.every((q) => Object.keys(q).sort().join() === "package,version" && Object.keys(q.package).sort().join() === "ecosystem,name"));
  check("explica qué ajuste falta y cómo", text.includes("Respaldo externo reciente") && text.includes("Conecta Google Drive"));
  check("nada se sale de la pantalla", await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(panel, "seguridad");

  mode = "caida";
  await panel.getByRole("button", { name: "Revisar ahora" }).tap();
  await panel.getByRole("alert").filter({ hasText: "no respondió" }).waitFor();
  check("si osv.dev falla lo dice y conserva lo anterior", await panel.getByText("1 vulnerabilidad conocida por resolver").isVisible());

  mode = "limpia";
  await panel.getByRole("button", { name: "Revisar ahora" }).tap();
  await panel.getByText("Sin vulnerabilidades conocidas").waitFor();
  const { findings, scans } = await (await operator.context.request.get("/api/admin/security")).json();
  check("lo arreglado queda en el historial como resuelto", findings.length === 1 && Boolean(findings[0].resolvedAt) && scans.length === 2 && scans[0].resolved === 1, { findings, scans });

  const draft = await panel.goto("/legal/privacidad");
  check("quien opera lee el borrador, marcado como tal", draft.status() === 200 && await panel.getByText("Borrador: solo tú lo ves").isVisible() && await panel.getByText("[COMPLETAR: nombre o razón social]").first().isVisible());
  await shot(panel, "legal");
  check("un documento que no existe da 404", (await panel.goto("/legal/otro")).status() === 404);
  check("sin errores de JavaScript", errors.length === 0, errors);
} catch (error) {
  failures += 1;
  console.error(error);
} finally {
  await browser.close();
  await sql.end();
  osv.close();
}
console.log(failures ? `\n${failures} fallos` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

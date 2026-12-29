/**
 * E2E de Analytics y Search Console con un Google simulado en GOOGLE_MOCK_PORT
 * (4014): permiso, un solo uso, cuentas por negocio, renovación entre varias
 * peticiones, permiso retirado y que ninguna clave salga. La app debe apuntar
 * GOOGLE_ACCOUNTS_BASE_URL y GOOGLE_OAUTH_BASE_URL a http://127.0.0.1:4014 y
 * GOOGLE_APIS_BASE_URL a http://127.0.0.1:4014/apis. No sustituye a Google real.
 */
import { createHash, generateKeyPairSync, verify } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import postgres from "postgres";
import { chromium, devices } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "";
const local = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!DB || !local(BASE) || !local(DB)) throw new Error("e2e-google-datos solo puede ejecutarse contra localhost y una base local");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let failures = 0;
function check(name, ok, detail) { console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`); if (!ok) failures += 1; }
const run = Date.now().toString(36);
const PASSWORD = "password-e2e-123";
const PORT = Number(process.env.GOOGLE_MOCK_PORT ?? 4014);
const CLIENT = "123-abc.apps.googleusercontent.com";
/** Cuenta de servicio de mentira: el simulador comprueba la firma, como Google. */
const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const FILE_EMAIL = "arveo-crm@proyecto-e2e.iam.gserviceaccount.com";
const FILE_KEY = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const keyFile = (extra = {}) => JSON.stringify({ type: "service_account", project_id: "proyecto-e2e", client_email: FILE_EMAIL, private_key: FILE_KEY, token_uri: "http://127.0.0.1:1/robo", ...extra });
const sql = postgres(DB, { max: 1, onnotice: () => undefined });
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {});

const google = { account: { sub: "1", email: "ana@e2e.test" }, drop: "", codes: new Map(), revoked: new Set(), refreshes: 0, slow: 0, noRefresh: false, consents: [], valid: new Set(), n: 0, api: null, revokes: 0 };
const server = createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", async () => {
    const form = new URLSearchParams(Buffer.concat(chunks).toString());
    const json = (status, body) => { res.statusCode = status; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(body)); };
    if (url.pathname === "/o/oauth2/v2/auth") {
      const q = Object.fromEntries(url.searchParams);
      google.consents.push(q);
      const code = `code-${++google.n}`;
      google.codes.set(code, { ...q, account: google.account });
      res.statusCode = 302; res.setHeader("location", `${q.redirect_uri}?state=${encodeURIComponent(q.state)}&code=${code}`); return res.end();
    }
    if (url.pathname === "/revoke") { google.revokes++; return json(200, {}); }
    if (url.pathname === "/token") {
      const issue = (key, scope, extra) => { const access = `access-${key}-${++google.n}`; google.valid.add(access); return json(200, { access_token: access, expires_in: 3600, scope, ...extra }); };
      if (form.get("grant_type") === "urn:ietf:params:oauth:grant-type:jwt-bearer") {
        google.files = (google.files ?? 0) + 1;
        const [head, claims, signature] = (form.get("assertion") ?? "").split(".");
        const { iss, scope } = JSON.parse(Buffer.from(claims, "base64url").toString());
        const signed = verify("RSA-SHA256", Buffer.from(`${head}.${claims}`), pair.publicKey, Buffer.from(signature, "base64url"));
        return signed && iss === FILE_EMAIL && !google.fileRevoked && scope === "https://www.googleapis.com/auth/analytics.readonly" ? issue("archivo", scope) : json(400, { error: "invalid_grant", error_description: "Invalid JWT Signature." });
      }
      if (form.get("grant_type") === "refresh_token") {
        google.refreshes++;
        if (google.slow) await new Promise((r) => setTimeout(r, google.slow));
        if (google.revoked.has(form.get("refresh_token"))) return json(400, { error: "invalid_grant" });
        return issue("r", "");
      }
      const grant = google.codes.get(form.get("code"));
      if (!grant) return json(400, { error: form.get("client_secret")?.includes("invalid") ? "invalid_client" : "invalid_grant" });
      google.codes.delete(form.get("code"));
      if (createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url") !== grant.code_challenge) return json(400, { error: "invalid_grant", error_description: "PKCE" });
      const id_token = `x.${Buffer.from(JSON.stringify({ iss: "https://accounts.google.com", aud: CLIENT, exp: Date.now() / 1000 + 600, email_verified: true, ...grant.account })).toString("base64url")}.y`;
      return issue(grant.account.sub, grant.scope.split(" ").filter((scope) => !google.drop || !scope.includes(google.drop)).join(" "), { id_token, ...(google.noRefresh ? {} : { refresh_token: `SECRETO-refresh-${grant.account.sub}-${google.n}` }) });
    }
    const access = req.headers.authorization?.slice(7);
    if (!google.valid.has(access)) return json(401, { error: { status: "UNAUTHENTICATED" } });
    if (google.api) { const answer = google.api(url.pathname); if (answer) return json(...answer); }
    if (url.pathname.endsWith("/accountSummaries")) return json(200, { accountSummaries: [{ displayName: "Inmobiliaria", propertySummaries: [{ property: "properties/111", displayName: "Sitio principal" }, { property: "properties/222", displayName: "Blog" }, { property: "properties/5550001", displayName: "Sitio nuevo" }] }] });
    if (url.pathname.endsWith(":runReport")) return json(200, { rows: [{ dimensionValues: [{ value: "google / organic" }], metricValues: Array.from({ length: 7 }, (_, i) => ({ value: String(100 + i) })) }] });
    if (url.pathname.endsWith("/webmasters/v3/sites")) return json(200, { siteEntry: [{ siteUrl: "sc-domain:casas.test", permissionLevel: "siteOwner" }, { siteUrl: "https://ajeno.test/", permissionLevel: "siteUnverifiedUser" }] });
    if (url.pathname.endsWith("/searchAnalytics/query")) return json(200, { rows: [{ keys: ["casas en renta"], clicks: 12, impressions: 340, ctr: 0.035, position: 8.4 }] });
    if (url.pathname.endsWith("/manager/v1/events:ingest")) {
      google.ingested.push(JSON.parse(Buffer.concat(chunks).toString()));
      return google.managerDown ? json(503, { error: { status: "UNAVAILABLE" } }) : json(200, { requestId: `req-${google.ingested.length}` });
    }
    if (url.pathname.endsWith("/manager/v1/requestStatus:retrieve")) return json(200, { requestStatusPerDestination: [google.verdict] });
    if (url.pathname.endsWith("/v26/customers:listAccessibleCustomers")) return json(200, { resourceNames: ["customers/1000000001", "customers/3000000003"] });
    const ads = url.pathname.match(/\/ads\/v26\/customers\/(\d+)\/googleAds:search$/);
    if (ads) {
      const { query } = JSON.parse(Buffer.concat(chunks).toString());
      const login = req.headers["login-customer-id"];
      google.ads = { customer: ads[1], login, token: req.headers["developer-token"] };
      const denied = (code) => json(403, { error: { status: "PERMISSION_DENIED", details: [{ errors: [{ errorCode: { authorizationError: code } }] }] } });
      if (google.adsError) return denied(google.adsError);
      if (ads[1] === "3000000003") return denied("CUSTOMER_NOT_ENABLED");
      if (query.includes("FROM conversion_action")) return json(200, { results: ads[1] === "2000000002" && query.includes("UPLOAD_CLICKS") ? [{ conversionAction: { id: "777", name: "Venta cerrada" } }] : [] });
      if (query.includes("FROM customer_client")) return json(200, { results: [{ customerClient: { id: "1000000001", descriptiveName: "Agencia", manager: true } }, { customerClient: { id: "2000000002", descriptiveName: "Casas del Mar", currencyCode: "MXN" } }] });
      if (login !== "1000000001" || ads[1] !== "2000000002") return denied("USER_PERMISSION_DENIED");
      if (query.includes("segments.date,")) {
        google.dailyQuery = query;
        const daily = (date, cost) => ({ campaign: { id: "11", name: "Preventa", status: "ENABLED" }, customer: { currencyCode: "MXN" }, segments: { date }, metrics: { costMicros: String(cost * 1e6), impressions: "9", clicks: "3", conversions: 0.5 } });
        return json(200, { results: google.daily.map(([date, cost]) => daily(date, cost)) });
      }
      const row = (id, name, status, cost, impressions) => ({ campaign: { id, name, status }, customer: { currencyCode: "MXN" }, metrics: { costMicros: String(cost * 1e6), impressions: String(impressions), clicks: "10", conversions: 1, conversionsValue: 0 } });
      // Dos páginas: el total tiene que sumar las dos.
      return JSON.parse(Buffer.concat(chunks).toString()).pageToken
        ? json(200, { results: [row("12", "Quitada con gasto", "REMOVED", 50, 100), row("13", "Quitada sin uso", "REMOVED", 0, 0)] })
        : json(200, { results: [row("11", "Preventa", "ENABLED", 1200.5, 4000)], nextPageToken: "dos" });
    }
    json(404, { error: { status: "NOT_FOUND" } });
  });
});
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));

const seen = [];
async function person(name, options = {}) {
  const context = await browser.newContext({ baseURL: BASE, locale: "es-MX", serviceWorkers: "block", ...options });
  context.setDefaultTimeout(20_000);
  const email = `${name}-${run}@e2e.test`;
  const call = async (path, method = "GET", data) => { const res = await context.request.fetch(BASE + path, { method, headers: { origin: BASE }, maxRedirects: 0, ...(data ? { data } : {}) }); const text = await res.text(); seen.push(text); let json = null; try { json = JSON.parse(text); } catch { /* no era JSON */ } return { status: res.status(), json, location: res.headers().location }; };
  const must = async (...args) => { const res = await call(...args); if (res.status >= 400) throw new Error(`${args[1] ?? "GET"} ${args[0]}: ${res.status} ${JSON.stringify(res.json)}`); return res.json; };
  return { context, email, call, must };
}
async function company(name, options) {
  const owner = await person(name, options);
  await owner.must("/api/auth/sign-up/email", "POST", { email: owner.email, password: PASSWORD, name });
  await owner.call("/api/auth/organization", "POST", { name: `${name} ${run}` });
  const [{ org }] = await sql`select m.organization_id as org from member m join "user" u on u.id = m.user_id where u.email = ${owner.email}`;
  return { ...owner, org };
}
/** Todo el recorrido sin navegador: devuelve a dónde manda el CRM al terminar. */
async function authorize(who, service, connectionId, finisher = who) {
  const { url } = await who.must("/api/google/connect", "POST", { service, connectionId });
  const back = (await fetch(url, { redirect: "manual" })).headers.get("location");
  return { back, done: await finisher.call(back.replace(BASE, "")) };
}
const outcome = (location) => new URL(location, BASE).searchParams.get("resultado");

try {
  const owner = await company("google", devices["iPhone 13"]);
  check("sin app registrada lo dice", (await owner.call("/api/google/connect", "POST", { service: "analytics" })).status === 409);

  // Con archivo JSON: no hace falta la app registrada.
  const filePage = await owner.context.newPage();
  await filePage.goto("/settings/google-datos");
  const fileCard = filePage.locator('[data-google-service="analytics"]');
  check("sin app el botón sigue apagado", await fileCard.getByRole("button", { name: "Conectar" }).isDisabled());
  check("Search Console no ofrece archivo", await filePage.locator('[data-google-service="search-console"]').getByText("Usar un archivo JSON").count() === 0);
  await fileCard.getByText("Usar un archivo JSON").click();
  const upload = (text) => fileCard.locator('input[type="file"]').setInputFiles({ name: "clave.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await upload(JSON.stringify({ web: { client_id: CLIENT, client_secret: "SECRETO" } }));
  await fileCard.getByText("Ese JSON es del ID de cliente").waitFor();
  const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  await upload(keyFile({ private_key: stranger }));
  await fileCard.getByText("Google ya no acepta ese archivo").waitFor();
  check("un archivo que Google rechaza no se guarda", (await sql`select 1 from google_connection where organization_id = ${owner.org}`).length === 0);
  if (SHOTS) await filePage.screenshot({ path: `${SHOTS}/1-archivo.png`, fullPage: true });
  google.api = (path) => path.endsWith("/accountSummaries") ? [403, { error: { status: "PERMISSION_DENIED", details: [{ reason: "SERVICE_DISABLED" }] } }] : null;
  await upload(keyFile());
  await fileCard.getByText("Falta activar Analytics Data").waitFor();
  const number = fileCard.getByLabel("Número de la propiedad");
  await number.fill("G-ABC123");
  check("el número con G- no se puede guardar", await fileCard.getByRole("button", { name: "Guardar" }).isDisabled());
  check("los enlaces llevan al proyecto del archivo", (await fileCard.getByRole("link", { name: "Analytics Admin" }).getAttribute("href")).endsWith("?project=proyecto-e2e"));
  if (SHOTS) await filePage.screenshot({ path: `${SHOTS}/2-numero.png`, fullPage: true });
  await number.fill("556920206");
  await fileCard.getByRole("button", { name: "Guardar" }).click();
  await fileCard.getByText("Conectado", { exact: true }).waitFor();
  check("sin lista, el número de la propiedad alcanza", (await owner.must("/api/google/connections")).services[0].resourceId === "556920206");
  google.api = null;
  await fileCard.getByRole("button", { name: "Cambiar propiedad" }).click();
  await fileCard.getByLabel("Elige qué ver").selectOption({ label: "Sitio nuevo" });
  await fileCard.getByText("Sitio nuevo").waitFor();
  await fileCard.getByText("Ver cifras").click();
  await fileCard.getByText("google / organic").first().waitFor();
  check("con archivo se ven las cifras", (await fileCard.innerText()).includes(FILE_EMAIL));
  check("la tarjeta cabe en el teléfono", await filePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (SHOTS) await filePage.screenshot({ path: `${SHOTS}/3-conectado.png`, fullPage: true });
  check("el Dashboard lee con el archivo", (await owner.must("/api/analytics/dashboard?period=7d")).connections.ga4.status === "connected");
  google.api = (path) => path.includes("runReport") ? [403, { error: { status: "PERMISSION_DENIED" } }] : null;
  const noReader = await owner.call("/api/google/report?service=analytics");
  check("sin acceso pide agregar el correo como Lector", noReader.status === 403 && noReader.json.error.message.includes("Lector"), noReader.json);
  google.api = null;
  const [stored] = await sql`select * from google_connection where organization_id = ${owner.org}`;
  check("la clave del archivo queda cifrada", !JSON.stringify(stored).includes("PRIVATE KEY") && stored.client_id === "service_account");
  await sql`update google_connection set access_expires_at = now() - interval '1 hour' where organization_id = ${owner.org}`;
  google.files = 0;
  const fileBurst = await Promise.all(Array.from({ length: 4 }, () => owner.call("/api/google/resources?service=analytics")));
  check("con archivo, varias consultas renuevan una sola vez", fileBurst.every((r) => r.status === 200) && google.files === 1, [fileBurst.map((r) => r.status), google.files]);
  await sql`update google_connection set access_expires_at = now() - interval '1 hour' where organization_id = ${owner.org}`;
  google.fileRevoked = true;
  const lost = await owner.call("/api/google/report?service=analytics");
  check("clave borrada en Google: pide otra", lost.status === 409 && lost.json.error.message.includes("clave nueva"), lost.json);
  await filePage.reload();
  await fileCard.getByText("Reconectar").waitFor();
  google.fileRevoked = false;
  await fileCard.getByText("Usar un archivo JSON").click();
  await fileCard.getByLabel("O pega su contenido").fill(keyFile());
  await fileCard.getByRole("button", { name: "Conectar con este JSON" }).click();
  await fileCard.getByText("Conectado", { exact: true }).waitFor();
  check("pegar una clave nueva arregla y conserva la propiedad", (await owner.must("/api/google/connections")).services[0].resourceId === "5550001");
  await filePage.close();
  await owner.must("/api/settings/google/app", "PUT", { clientId: CLIENT, clientSecret: "SECRETO-app" });
  const other = await company("ajeno");
  const advisor = await person("asesor-g");
  await owner.must("/api/settings/team", "POST", { name: "Aldo", email: advisor.email, password: PASSWORD, role: "member" });
  await advisor.must("/api/auth/sign-in/email", "POST", { email: advisor.email, password: PASSWORD });
  check("un asesor no entra", (await advisor.call("/api/google/connections")).status === 403 && (await advisor.call("/api/google/connect", "POST", { service: "analytics" })).status === 403);

  check("un asesor no carga archivos", (await advisor.call("/api/google/service-account", "POST", { json: keyFile() })).status === 403);
  const [fileRow] = (await owner.must("/api/google/connections")).connections;
  check("un archivo no sirve para pedir permisos por el botón", (await owner.call("/api/google/connect", "POST", { service: "search-console", connectionId: fileRow.id })).status === 404);
  await owner.must("/api/google/disconnect", "POST", { service: "analytics" });
  check("al desconectar se borra la clave del archivo", (await sql`select 1 from google_connection where organization_id = ${owner.org}`).length === 0 && google.revokes === 0);
  await owner.must("/api/google/service-account", "POST", { json: keyFile() });

  const page = await owner.context.newPage();
  await page.goto("/settings/google-datos");
  const card = page.locator('[data-google-service="analytics"]');
  await card.getByRole("button", { name: "Desconectar" }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Desconectar" }).click();
  await card.getByRole("button", { name: "Conectar", exact: true }).click();
  await page.getByText("Cuenta conectada.").waitFor();
  const [consent] = google.consents;
  check("pide solo lectura de Analytics, con PKCE", consent.scope === "openid email https://www.googleapis.com/auth/analytics.readonly" && consent.code_challenge_method === "S256" && consent.state.length >= 40, consent);
  await card.getByLabel("Elige qué ver").selectOption({ label: "Sitio principal" });
  await card.getByText("Conectado", { exact: true }).waitFor();
  check("se elige de una lista y queda guardada", (await owner.must("/api/google/connections")).services[0].resourceId === "111");
  await card.getByText("Ver cifras").click();
  await card.getByText("google / organic").first().waitFor();
  check("muestra las cifras", (await card.innerText()).includes("Usuarios activos"));
  check("cabe en el teléfono", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/google-datos.png`, fullPage: true });
  check("un identificador ajeno se rechaza", (await owner.call("/api/google/resources", "POST", { service: "analytics", id: "999" })).status === 422);
  check("el Dashboard de marketing usa esta cuenta", (await owner.must("/api/analytics/dashboard?period=7d")).connections.ga4.status === "connected");

  const { connections: [first] } = await owner.must("/api/google/connections");
  const added = await authorize(owner, "search-console", first.id);
  const asked = google.consents.at(-1);
  check("agregar un servicio conserva los permisos y no crea otra cuenta", outcome(added.done.location) === "ok" && asked.scope.includes("analytics.readonly") && asked.scope.includes("webmasters.readonly") && asked.login_hint === "ana@e2e.test" && (await owner.must("/api/google/connections")).connections.length === 1, asked);
  const sites = (await owner.must("/api/google/resources?service=search-console")).resources;
  check("solo ofrece sitios con permiso", sites.length === 1 && sites[0].name === "casas.test", sites);
  await owner.must("/api/google/resources", "POST", { service: "search-console", id: "sc-domain:casas.test" });
  const search = (await owner.must("/api/google/report?service=search-console&days=7")).report;
  check("Search Console trae clics y consultas", search.totals[0].value === 12 && search.tables[0].rows[0].name === "casas en renta", search);

  // Google Ads con el mismo botón, a través de una cuenta de administrador.
  const adsAdded = await authorize(owner, "ads", first.id);
  check("Google Ads se agrega a la misma cuenta", outcome(adsAdded.done.location) === "ok" && google.consents.at(-1).scope.includes("auth/adwords"), adsAdded.done.location);
  const dash = async () => (await owner.must("/api/analytics/dashboard?period=7d")).googleAds;
  const pending = await dash();
  check("sin elegir cuenta no dice conectado", pending.status === "configured" && pending.message.includes("Elige"), pending);
  const accounts = (await owner.must("/api/google/resources?service=ads")).resources;
  check("lista las cuentas con anuncios; una cancelada no estorba", accounts.length === 1 && accounts[0].id === "1000000001:2000000002" && accounts[0].name === "Casas del Mar (MXN)" && accounts[0].group === "Agencia", accounts);
  check("una cuenta ajena se rechaza", (await owner.call("/api/google/resources", "POST", { service: "ads", id: "9999999999" })).status === 422);
  await page.reload();
  const adsCard = page.locator('[data-google-service="ads"]');
  const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const costs = async () => (await sql`select date_start::text as day, spend_cents::float8 as cents from campaign_insight where organization_id = ${owner.org} and platform = 'google_ads' order by date_start`).map((row) => `${row.day}:${row.cents}`).join(" ");
  const until = async (expected) => { for (let n = 0; n < 40 && (await costs()) !== expected; n++) await page.waitForTimeout(250); return (await costs()) === expected; };
  google.daily = [[ago(30), 10], [ago(3), 20.25], [ago(2), 5]];
  await adsCard.getByLabel("Elige qué ver").selectOption({ label: "Casas del Mar (MXN)" });
  await adsCard.getByText("Conectado", { exact: true }).waitFor();
  const spent = await dash();
  check("el Dashboard suma todas las páginas y lo que gastó una campaña quitada", spent.status === "connected" && spent.metrics.totals.spend === 125050 && spent.metrics.campaigns.length === 2, spent);
  check("consulta por la administradora y sin developer token", google.ads.login === "1000000001" && google.ads.customer === "2000000002" && google.ads.token === undefined, google.ads);
  check("al elegir la cuenta guarda el costo de cada día", await until(`${ago(30)}:1000 ${ago(3)}:2025 ${ago(2)}:500`), await costs());
  google.daily = [[ago(3), 21]];
  await owner.must("/api/google/resources", "POST", { service: "ads", id: "1000000001:2000000002" });
  check("releer la semana corrige, no duplica y conserva lo anterior", await until(`${ago(30)}:1000 ${ago(3)}:2100`), await costs());
  const traced = async (period) => (await owner.must(`/api/trazabilidad?period=${period}`));
  const invested = (report) => report.byCampaign.filter((row) => row.platform === "google_ads").reduce((total, row) => total + (row.spendCents ?? 0), 0);
  const tracedNow = await traced("7d");
  check("«Del anuncio a la venta» muestra la misma inversión, sin contarla dos veces", invested(tracedNow) === 125050, tracedNow.byCampaign);
  google.adsError = "USER_PERMISSION_DENIED";
  const tracedSaved = await traced("90d");
  check("si Google no contesta se usa lo guardado y se avisa", invested(tracedSaved) === 3100 && tracedSaved.spendState.google === "error", [tracedSaved.byCampaign, tracedSaved.spendState]);
  google.adsError = "";
  check("lo de Google no aparece como campaña de Meta", !JSON.stringify((await owner.must("/api/ads/campaigns?period=90d"))).includes("Preventa"));
  await adsCard.getByText("Ver cifras").click();
  await adsCard.getByText("1,250.50", { exact: true }).waitFor();
  check("la tarjeta de Google Ads cabe en el teléfono", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (SHOTS) await adsCard.screenshot({ path: `${SHOTS}/google-ads.png` });
  const states = await owner.must("/api/settings/connections-status");
  check("Conexiones muestra la cuenta de Google Ads y no la mezcla con Analytics", states.status.google_ads === "connected" && states.google_ads_customer.startsWith("Casas del Mar") && !states.ga4_property.includes("Casas del Mar"), states);
  google.adsError = "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION";
  const testOnly = await owner.call("/api/google/report?service=ads");
  check("acceso de prueba: dice qué pedir en Google Cloud", testOnly.status === 409 && testOnly.json.error.message.includes("Explorer"), testOnly.json);
  google.adsError = "";
  // Ventas de vuelta a Google Ads.
  google.ingested = [];
  const person2 = async (name, phone, click) => {
    const { contact } = await owner.must("/api/contacts", "POST", { name, phone });
    if (click) await sql`insert into attribution_event (id, organization_id, contact_id, touch_type, attribution_type, click_id, click_id_type, occurred_at) values (${`atv_${click}`}, ${owner.org}, ${contact.id}, 'last', 'declarado', ${click}, 'gclid', now() - interval '2 days')`;
    return contact.id;
  };
  const close = (id, earningCents) => owner.must(`/api/contacts/${id}/cierres`, "POST", { amountCents: 250_000_000, ...(earningCents ? { earningCents } : {}) });
  const rows = () => sql`select g.*, l.contact_id from google_conversion g join lead l on l.id = g.lead_id where g.organization_id = ${owner.org} order by g.created_at`;
  const early = await person2("Antes de conectar", "526641230000", "clic-temprano");
  await close(early);
  check("sin conectar la tarjeta no se anota ni se manda nada", (await rows()).length === 0);
  const sales = await authorize(owner, "ads-ventas", first.id);
  check("las ventas piden su propio permiso", outcome(sales.done.location) === "ok" && google.consents.at(-1).scope.includes("auth/datamanager"), sales.done.location);
  const actions = (await owner.must("/api/google/resources?service=ads-ventas")).resources;
  check("lista solo las conversiones a las que se puede avisar", actions.length === 1 && actions[0].id === "1000000001:2000000002/777" && actions[0].name === "Venta cerrada", actions);
  await owner.must("/api/google/resources", "POST", { service: "ads-ventas", id: actions[0].id });
  const buyer = await person2("Compradora", "526641230001", "clic-venta");
  await close(buyer, 7_500_000);
  await close(await person2("Sin clic", "526641230002"));
  const [queued, extra] = await rows();
  check("una venta con clic de Google queda en espera una hora; sin clic no se anota", queued?.contact_id === buyer && !extra && queued.status === "pending" && google.ingested.length === 0 && (queued.next_run_at - queued.created_at) / 60_000 > 55, [queued, extra]);
  const sendNow = async () => {
    await sql`update google_conversion set next_run_at = now() - interval '1 minute' where organization_id = ${owner.org} and next_run_at is not null`;
    // Sin bloquear: el Google simulado vive en este mismo proceso.
    await promisify(execFile)("node_modules/.bin/tsx", ["-e", "import('./src/server/google/conversions.ts').then((m) => (m.sendDueGoogleConversions ?? m.default.sendDueGoogleConversions)()).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); })"], { timeout: 60_000 });
    return rows();
  };
  google.managerDown = true;
  const [retrying] = await sendNow();
  check("si Google no contesta se reintenta después", google.ingested.length > 0 && retrying.status === "pending" && retrying.attempts === 1 && retrying.next_run_at > new Date(), retrying);
  google.managerDown = false; google.ingested = [];
  const [sent] = await sendNow();
  const [event] = google.ingested[0]?.events ?? [];
  check("manda el clic y lo que se va a cobrar, no el precio de la propiedad", sent.status === "sent" && event?.adIdentifiers.gclid === "clic-venta" && event.conversionValue === 75_000 && event.currency === "MXN" && event.transactionId === sent.id, google.ingested);
  check("no manda nombre, teléfono ni correo", !/Compradora|6641230001|@/.test(JSON.stringify(google.ingested)));
  google.verdict = { requestStatus: "SUCCESS" };
  check("cuando Google la cuenta, queda contada", (await sendNow())[0].status === "accepted");
  const doubt = await person2("Dudosa", "526641230003", "clic-dudoso");
  await close(doubt);
  await sql`update lead set stage_id = (select s.id from pipeline_stage s where s.organization_id = lead.organization_id and s.pipeline = (select p.pipeline from pipeline_stage p where p.id = lead.stage_id) and s.kind not in ('won', 'lost', 'qualified') order by s.position limit 1) where contact_id = ${doubt}`;
  google.ingested = [];
  const corrected = (await sendNow()).find((row) => row.contact_id === doubt);
  check("una venta corregida a tiempo no se manda", corrected.status === "skipped" && google.ingested.length === 0, corrected);
  const bad = await person2("Rechazada", "526641230004", "clic-malo");
  await close(bad, 100_000);
  await sendNow();
  google.verdict = { requestStatus: "FAILED", errorInfo: { errorCounts: [{ reason: "PROCESSING_ERROR_REASON_INVALID_GCLID" }] } };
  const rejected = (await sendNow()).find((row) => row.contact_id === bad);
  check("si Google la rechaza se dice por qué", rejected.status === "failed" && rejected.error.includes("INVALID_GCLID"), rejected);
  const results = (await owner.must("/api/google/report?service=ads-ventas&days=7")).report;
  check("la tarjeta cuenta lo enviado y lo rechazado", results.totals[0].value === 1 && results.totals[3].value === 2 && results.tables[0].rows.length === 2, results);
  await page.reload();
  const salesCard = page.locator('[data-google-service="ads-ventas"]');
  await salesCard.getByText("Ver cifras").click();
  await salesCard.getByText("Google las contó").waitFor();
  check("la tarjeta de ventas cabe en el teléfono", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (SHOTS) await salesCard.screenshot({ path: `${SHOTS}/google-ventas.png` });
  await owner.must("/api/google/disconnect", "POST", { service: "ads-ventas" });
  check("otro negocio no ve mi cuenta de anuncios", (await other.call("/api/google/resources?service=ads")).status === 409);
  await owner.must("/api/google/disconnect", "POST", { service: "ads" });
  check("al quitar Google Ads siguen Analytics y Search Console", (await owner.must("/api/google/connections")).services.length === 2 && (await dash()).status === "disconnected");

  check("el regreso de Google sirve una sola vez", outcome((await owner.call(added.back.replace(BASE, ""))).location) !== "ok" || false, added.back);
  const stolen = await authorize(owner, "analytics", null, other);
  check("otro negocio no puede terminar mi permiso", !stolen.done.location?.includes("resultado=ok") && (await other.must("/api/google/connections")).connections.length === 0, stolen.done);
  google.drop = "webmasters";
  const partial = await authorize(other, "search-console");
  check("si desmarcan la casilla no se da por conectado", outcome(partial.done.location) === "scope" && (await other.must("/api/google/connections")).services.length === 0, partial.done.location);
  google.drop = "";
  check("otro negocio no ve ni toca mi cuenta", (await other.call("/api/google/connect", "POST", { service: "analytics", connectionId: first.id })).status === 404 && (await other.call("/api/google/disconnect", "POST", { service: "analytics" })).status === 404 && (await other.call("/api/google/resources?service=analytics")).status === 409);

  // Varias peticiones con el permiso vencido: una sola renovación.
  await sql`update google_connection set access_expires_at = now() - interval '1 hour' where organization_id = ${owner.org}`;
  google.refreshes = 0; google.slow = 400;
  const burst = await Promise.all(Array.from({ length: 6 }, () => owner.call("/api/google/resources?service=analytics")));
  check("seis consultas a la vez renuevan una sola vez", burst.every((r) => r.status === 200) && google.refreshes === 1, [burst.map((r) => r.status), google.refreshes]);
  google.slow = 0; google.valid.clear(); google.refreshes = 0;
  check("si Google rechaza un permiso vigente, lo renueva y sigue", (await owner.call("/api/google/resources?service=analytics")).status === 200 && google.refreshes === 1);
  google.api = (path) => path.includes("runReport") ? [403, { error: { status: "PERMISSION_DENIED" } }] : null;
  const denied = await owner.call("/api/google/report?service=analytics");
  check("sin acceso a la propiedad dice qué hacer y no cambia de método", denied.status === 403 && denied.json.error.message.includes("no tiene acceso"), denied.json);
  google.api = () => [403, { error: { status: "PERMISSION_DENIED", details: [{ reason: "SERVICE_DISABLED" }] } }];
  check("función apagada en Google Cloud se explica", (await owner.call("/api/google/resources?service=analytics")).json.error.code === "google_api_disabled");
  google.api = null;

  // Alguien copia la clave cifrada de un negocio a otro: no sirve.
  await authorize(other, "analytics");
  await sql`update google_connection set refresh_token = (select refresh_token from google_connection where organization_id = ${owner.org}), access_token = null where organization_id = ${other.org}`;
  check("una clave copiada de otro negocio no abre", (await other.call("/api/google/resources?service=analytics")).status === 409);

  const [row] = await sql`select * from google_connection where organization_id = ${owner.org}`;
  check("las claves se guardan cifradas", !JSON.stringify(row).includes("SECRETO") && !JSON.stringify(row).includes("access-r"));
  await sql`update google_connection set access_expires_at = now() - interval '1 hour' where organization_id = ${owner.org}`;
  for (let n = 0; n < 60; n++) google.revoked.add(`SECRETO-refresh-1-${n}`);
  google.refreshes = 0;
  const gone = [await owner.call("/api/google/resources?service=analytics"), await owner.call("/api/google/resources?service=analytics")];
  check("permiso retirado: pide reconectar y deja de insistir", gone.every((r) => r.status === 409) && google.refreshes === 1 && (await owner.must("/api/google/connections")).connections[0].status === "needs_reauth", [gone.map((r) => r.status), google.refreshes]);
  check("y el resto del CRM sigue", (await owner.call("/api/health")).status === 200);
  google.revoked.clear();
  const doctor = (() => { try { return execFileSync("node", ["scripts/doctor-google.mjs"], { env: process.env }).toString(); } catch (error) { return error.stdout.toString(); } })();
  check("el diagnóstico lo detecta sin mostrar claves", /GOOGLE OAUTH: OK/.test(doctor) && /ANALYTICS \[.*NEEDS_REAUTH/.test(doctor) && !doctor.includes("SECRETO"), doctor);
  const again = await authorize(owner, "analytics", first.id);
  check("reconectar arregla y conserva lo elegido", outcome(again.done.location) === "ok" && (await owner.must("/api/google/connections")).services.find((s) => s.service === "analytics").resourceId === "111");
  await owner.must("/api/google/service-account", "POST", { json: keyFile() });
  const swapped = await owner.must("/api/google/connections");
  check("cambiar a archivo no arrastra la propiedad ni toca Search Console", swapped.connections.length === 2 && swapped.services.find((s) => s.service === "analytics").resourceId === null && swapped.services.find((s) => s.service === "search-console").connectionId === first.id, swapped);
  await authorize(owner, "analytics", first.id);
  check("al volver a la cuenta se borra el archivo", (await owner.must("/api/google/connections")).connections.every((c) => !c.file));
  await owner.must("/api/google/disconnect", "POST", { service: "analytics" });
  check("quitar un servicio deja el otro", (await owner.must("/api/google/connections")).services.length === 1 && google.revokes === 0);
  await owner.must("/api/google/disconnect", "POST", { service: "search-console" });
  check("al quitar el último se borran las claves", (await sql`select 1 from google_connection where organization_id = ${owner.org}`).length === 0);
  check("ninguna respuesta trajo una clave", !seen.some((text) => /SECRETO|PRIVATE KEY|access-(r|1|archivo)-/.test(text)));
} catch (error) {
  check("la prueba terminó", false, String(error?.stack ?? error));
} finally {
  await browser.close();
  await sql.end();
  server.close(); server.closeAllConnections();
}
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);

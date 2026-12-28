/**
 * E2E de Meta Ads: guardar la conexión lee las campañas, el Dashboard muestra
 * todas las páginas sin duplicar leads, y una lectura rechazada se ve como
 * falla y no como «sin campañas».
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true, WA_MOCK_ENABLED=true y
 * META_GRAPH_BASE_URL=<app>/api/dev/wa-mock/graph.
 */
import { chromium } from "playwright";
import { sinAccesosRapidos } from "./lib/accesos-rapidos.mjs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-meta-ads solo puede ejecutarse contra localhost");
}

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}

const run = Date.now().toString(36);
const browser = await chromium.launch({
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}),
});
try {
  const context = await browser.newContext({ locale: "es-MX", viewport: { width: 1440, height: 1000 }, extraHTTPHeaders: { origin: BASE } });
  await sinAccesosRapidos(context);
  const call = async (path, method = "GET", data) => {
    const res = await context.request.fetch(BASE + path, { method, data, timeout: 90_000 });
    if (!res.ok()) throw new Error(`${path}: ${res.status()} ${await res.text()}`);
    return res.json();
  };
  const campaigns = () => call("/api/ads/campaigns?period=30d");
  const waitFor = async (done) => {
    for (let i = 0; i < 40; i += 1) {
      const data = await campaigns();
      if (done(data)) return data;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return campaigns();
  };

  await call("/api/auth/sign-up/email", "POST", { email: `ads-${run}@e2e.test`, password: "password-e2e-123", name: "Dueña" });
  await call("/api/auth/organization", "POST", { name: `Anuncios ${run}` });
  check("sin conectar lo dice", (await campaigns()).connection.status === "disconnected");

  const page = await context.newPage();
  const openAds = async () => {
    await page.goto(`${BASE}/dashboard`, { timeout: 90_000 });
    await page.getByRole("heading", { name: "Meta Business · Ads" }).waitFor({ timeout: 60_000 });
  };
  const save = (adAccountId) => call("/api/integrations/meta_ads", "POST", { adAccountId, accessToken: "token-de-prueba-9876" });

  // Cuenta que conecta bien pero a la que Meta le niega las campañas.
  await save("act_500");
  check("la prueba de conexión sale bien aunque la lectura falle", (await call("/api/integrations/meta_ads/test", "POST", {})).status === "connected");
  const denied = await waitFor((data) => data.connection.status === "error");
  check("la lectura rechazada se reporta con su motivo", denied.connection.status === "error" && /ads_read/.test(denied.connection.message), denied.connection);
  await openAds();
  check("el Dashboard muestra la falla", await page.getByText("No se pudieron leer tus campañas").waitFor({ timeout: 30_000 }).then(() => true, () => false));

  await save("500123");
  const data = await waitFor((d) => d.connection.status === "configured" && d.campaigns.length === 2);
  const { totals } = data;
  check("se suman todas las páginas", totals.spendCents === 20_000 && totals.impressions === 20_000, totals);
  check("cuenta conversaciones y su costo", totals.conversations === 80 && totals.costPerConversationCents === 250, totals);
  check("no duplica leads", totals.conversions === 20, totals);
  check("usa la moneda de la cuenta", data.currency === "USD", data.currency);
  check("trae video", totals.videoViews === 2_000 && totals.thruplay === 600, totals);
  check("el token nunca sale", !JSON.stringify(data).includes("token-de-prueba"));

  await openAds();
  const table = page.locator("table", { hasText: "Costo/conversación" });
  check("el Dashboard muestra la tabla por campaña", await table.getByText("Casas en venta").waitFor({ timeout: 30_000 }).then(() => true, () => false));
  check("y ya no muestra la falla", await page.getByText("No se pudieron leer tus campañas").count() === 0);
  if (process.env.E2E_SHOTS) {
    await page.waitForTimeout(1500);
    for (const [name, title] of [["meta-ads", "Meta Business · Ads"], ["meta-ads-tabla", "Campañas de Meta Ads"]]) {
      await page.locator("div.rounded-xl", { has: page.getByRole("heading", { name: title, exact: true }) }).last().screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` });
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  const overflow = await page.evaluate(() => {
    const scroller = document.querySelector("[data-dashboard-home] .overflow-y-auto");
    return Math.max(document.documentElement.scrollWidth - innerWidth, scroller.scrollWidth - scroller.clientWidth);
  });
  check("en el celular la tabla no ensancha la pantalla", overflow <= 1, overflow);

  // La cuenta deja de responder: las cifras guardadas siguen, con aviso.
  await save("act_500");
  await waitFor((d) => d.connection.status === "error");
  await openAds();
  check("con datos previos avisa que pueden estar atrasados", await page.getByText(/estas cifras pueden estar atrasadas/).waitFor({ timeout: 30_000 }).then(() => true, () => false));
} finally {
  await browser.close();
}

if (failures) {
  console.error(`${failures} comprobación(es) fallaron`);
  process.exit(1);
}
console.log("Todo bien");

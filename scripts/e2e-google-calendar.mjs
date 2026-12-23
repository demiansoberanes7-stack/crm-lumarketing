/**
 * Google Calendar de punta a punta: autorizar, volver, agendar con Meet y cancelar.
 * Guion: tests/e2e/us-agenda.md (US6).
 *
 * Requiere una BD de pruebas VACÍA, AGENDA=on y GOOGLE_ACCOUNTS_BASE_URL,
 * GOOGLE_OAUTH_BASE_URL y GOOGLE_CAL_BASE_URL apuntando a /api/dev/google-mock.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-google-calendar solo puede ejecutarse contra localhost");
}

let failures = 0;
function check(name, ok, details) {
  if (!ok) failures++;
  console.log(`${ok ? "  OK  " : "  FAIL"} ${name}${ok || details === undefined ? "" : ` — ${JSON.stringify(details)}`}`);
}
const mock = (path, init) => fetch(`${BASE}/api/dev/google-mock/${path}`, init).then((r) => r.json());

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}
);
const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(20_000);

async function call(path, method = "GET", data) {
  const response = await context.request.fetch(`${BASE}${path}`, { method, data, headers: { origin: BASE } });
  return { status: response.status(), json: await response.json().catch(() => null) };
}

try {
  await mock("_reset", { method: "POST" });
  const signUp = await call("/api/auth/sign-up/email", "POST", {
    email: "e2e-calendar@zorro.test",
    password: "password-e2e-123",
    name: "E2E",
  });
  if (signUp.status !== 200) throw new Error(`Sin sesión: ${JSON.stringify(signUp)}`);

  // — El negocio conecta su calendario —
  await page.goto(`${BASE}/settings/google`);
  await page.locator("#google-clientId").fill("123-abc.apps.googleusercontent.com");
  await page.locator("#google-clientSecret").fill("secreto-de-mentira");
  const consent = page.waitForRequest((request) => request.url().includes("/o/oauth2/v2/auth"));
  await page.getByRole("button", { name: "Autorizar con Google" }).click();
  const asked = new URL((await consent).url()).searchParams;
  check("pide solo el permiso de eventos y acceso duradero",
    asked.get("scope") === "https://www.googleapis.com/auth/calendar.events" && asked.get("access_type") === "offline",
    Object.fromEntries(asked));
  await page.getByText("Google Calendar del negocio conectado").waitFor();
  const saved = await call("/api/settings/google");
  check("la conexión del negocio queda guardada", saved.json?.connection?.status === "connected", saved);
  check("los secretos no vuelven al navegador", !JSON.stringify(saved.json).includes("de-mentira"));

  // — Y una persona el suyo, con la misma app —
  await page.goto(`${BASE}/settings/google`);
  await page.getByRole("button", { name: "Conectar mi calendario" }).click();
  await page.getByText("Tu calendario personal conectado").waitFor();
  const personal = await call("/api/settings/google/personal");
  check("la conexión personal queda guardada aparte", personal.json?.connection?.status === "connected", personal);

  // — Caminos infelices —
  await page.goto(`${BASE}/api/settings/google/oauth/callback?error=access_denied`);
  check("cancelar en Google se explica", await page.getByText("Cancelaste la autorización en Google.").isVisible());
  await page.goto(`${BASE}/api/settings/google/oauth/callback?code=x&state=ajeno`);
  check("un retorno falsificado se rechaza", await page.getByText("caducó o ya se usó").isVisible());
  const still = await call("/api/settings/google");
  check("y no toca la conexión buena", still.json?.connection?.status === "connected", still);

  // — La cita llega al calendario con su Meet —
  const allDay = [{ start: "09:00", end: "18:00" }];
  const settings = await call("/api/calendar/settings", "PUT", {
    weeklyHours: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((day) => [day, allDay])),
    slotMinutes: 30,
    minNoticeHours: 0,
    maxDaysAhead: 7,
    connector: "google",
  });
  check("la agenda acepta Google como conector", settings.status === 200, settings);
  const slots = (await call("/api/calendar/availability")).json?.slots ?? [];
  const startUtc = slots[0]?.startUtc;
  const made = await call("/api/bookings", "POST", { kind: "session", startUtc, title: "Cita de prueba" });
  check("la cita se agenda", made.status === 201, made);
  let google = await mock("_state");
  check("Google recibe un solo evento a la hora correcta",
    google.events.length === 1 && Date.parse(google.events[0].start) === Date.parse(startUtc), google);
  const listed = (await call("/api/bookings")).json?.bookings ?? [];
  check("la cita trae su enlace de Meet", JSON.stringify(listed).includes("https://meet.google.mock/"), listed);

  const cancelled = await call(`/api/bookings/${made.json?.booking?.id ?? made.json?.bookingId}`, "PATCH", { action: "cancel" });
  google = await mock("_state");
  check("cancelarla retira el evento", cancelled.status === 200 && google.events.length === 0, { cancelled, google });
} catch (error) {
  failures++;
  console.error(error, page.url());
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} fallo(s)` : "\nTodo verde");
process.exit(failures ? 1 : 0);

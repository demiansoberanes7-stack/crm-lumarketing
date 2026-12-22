/** Regresión de propiedades/publicaciones contra la app real y la BD aislada zorro_test. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { hashPassword } from "better-auth/crypto";
import postgres from "postgres";

const base = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).pathname !== "/zorro_test") {
  throw new Error("Esta prueba requiere DATABASE_URL apuntando a la base aislada zorro_test");
}
const host = new URL(base).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host) && process.env.E2E_ALLOW_REMOTE !== "1") {
  throw new Error("La prueba sólo corre contra local salvo E2E_ALLOW_REMOTE=1");
}

const sql = postgres(process.env.DATABASE_URL, { max: 2 });
const suffix = Date.now().toString(36);
const ownerEmail = `owner-properties-${suffix}@zorro.test`;
const advisorEmail = `advisor-properties-${suffix}@zorro.test`;
const foreignEmail = `foreign-properties-${suffix}@zorro.test`;
const password = "password-e2e-123";
const passwordHash = await hashPassword(password);
let checks = 0;
let ownerCookie = "";
let advisorCookie = "";
let foreignCookie = "";
let ownerId;
let advisorId;
let foreignId;
let orgId;
let propertyId;
let unassignedId;
let foreignPropertyId;
let saleListingId;
let rentListingId;
let photoId;

function check(name, condition) {
  assert.ok(condition, name);
  checks++;
  console.log(`OK ${name}`);
}

async function request(path, { method = "GET", body, cookie = ownerCookie, form, jar = "owner" } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { origin: base, ...(cookie ? { cookie } : {}), ...(form ? {} : { "content-type": "application/json" }) },
    body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) {
    const cookieJar = cookies.map((value) => value.split(";")[0]).join("; ");
    if (jar === "advisor") advisorCookie = cookieJar;
    else if (jar === "foreign") foreignCookie = cookieJar;
    else ownerCookie = cookieJar;
  }
  const data = await response.json().catch(() => null);
  return { status: response.status, data, response };
}

async function signIn(email, jar = "owner") {
  const result = await request("/api/auth/sign-in/email", { method: "POST", cookie: "", jar, body: { email, password } });
  check(`login ${email}`, result.status === 200);
  return result.data.user.id;
}

/**
 * Crea credenciales y un owner directamente en la BD aislada para que la suite
 * sea repetible cuando el registro público está cerrado. La autenticación y
 * todas las operaciones bajo prueba siguen pasando por HTTP real.
 */
async function createFixtureOwner(email, name, organizationName) {
  const userId = randomUUID();
  const organizationId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${userId}, ${name}, ${email}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO organization (id, name, slug, created_at)
      VALUES (${organizationId}, ${organizationName}, ${`e2e-${suffix}-${userId.slice(0, 8)}`}, now())`;
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${organizationId}, ${userId}, 'owner', now())`;
  });
  return { userId, organizationId };
}

try {
  // En desarrollo Next puede compilar una ruta bajo la primera petición. Esperar
  // su disponibilidad evita confundir ese 404 transitorio con un fallo real.
  let unauthenticatedStatus = 0;
  for (let attempt = 0; attempt < 90 && unauthenticatedStatus !== 401; attempt++) {
    const probe = await fetch(`${base}/api/propiedades`);
    unauthenticatedStatus = probe.status;
    await probe.arrayBuffer();
    if (unauthenticatedStatus !== 401) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  check("API de propiedades requiere sesión", unauthenticatedStatus === 401);
  // La suite es repetible: limpia únicamente los contadores de autenticación de
  // esta BD aislada, sin tocar límites de otros procesos ni datos de negocio.
  await sql`DELETE FROM rate_limit_bucket WHERE key LIKE '/sign-in/email:%' OR key LIKE '/sign-up/email:%'`;
  const ownerFixture = await createFixtureOwner(ownerEmail, "Owner propiedades E2E", `Negocio propiedades ${suffix}`);
  ownerId = ownerFixture.userId;
  orgId = ownerFixture.organizationId;
  await signIn(ownerEmail, "owner");

  const team = await request("/api/settings/team", {
    method: "POST",
    body: { name: "Asesor de pruebas", email: advisorEmail, password },
  });
  check("crear miembro real del equipo", team.status === 201);
  const [advisor] = await sql`SELECT id FROM "user" WHERE email = ${advisorEmail}`;
  advisorId = advisor.id;
  // El alta interna puede provisionar otro negocio. En esta BD de prueba la
  // membresía válida es sólo la del negocio bajo prueba.
  await sql`DELETE FROM member WHERE user_id = ${advisorId} AND organization_id <> ${orgId}`;
  await signIn(advisorEmail, "advisor");

  const foreignFixture = await createFixtureOwner(foreignEmail, "Owner ajeno E2E", `Negocio ajeno ${suffix}`);
  foreignId = foreignFixture.userId;
  await signIn(foreignEmail, "foreign");
  const foreignCreated = await request("/api/propiedades", {
    cookie: foreignCookie,
    method: "POST",
    body: {
      property: { code: `EXT-${suffix}`, type: "casa", address: "Calle externa", city: "Tijuana", neighborhood: "Externa" },
      listing: { operation: "venta", priceCents: 100_000_000, currency: "MXN" },
    },
  });
  check("crear propiedad en otro tenant", foreignCreated.status === 201);
  foreignPropertyId = foreignCreated.data.id;

  const created = await request("/api/propiedades", {
    method: "POST",
    body: {
      property: {
        code: `LMK-E2E-${suffix}`, type: "casa", address: `Calle prueba ${suffix}`,
        city: "Tijuana", neighborhood: "Centro E2E", areaM2: 180, bedrooms: 3, bathrooms: 2, parking: 2,
        description: "Propiedad temporal de prueba automatizada", coordinates: { lat: 32.5149, lng: -117.0382 },
      },
      listing: { operation: "venta", priceCents: 450_500_000, currency: "MXN" },
    },
  });
  check("crear propiedad física y primera publicación", created.status === 201);
  propertyId = created.data.id;

  const rental = await request(`/api/propiedades/${propertyId}/publicaciones`, {
    method: "POST",
    body: { operation: "renta", priceCents: 250_000_000, currency: "USD" },
  });
  check("agregar renta independiente en USD", rental.status === 201);
  rentListingId = rental.data.listingId;

  let loaded = (await request(`/api/propiedades/${propertyId}`)).data.property;
  saleListingId = loaded.listings.find((listing) => listing.operation === "venta").id;
  check("recargar conserva venta MXN y renta USD", loaded.listings.length === 2
    && loaded.listings.some((listing) => listing.operation === "venta" && listing.currency === "MXN" && listing.priceCents === 450_500_000)
    && loaded.listings.some((listing) => listing.operation === "renta" && listing.currency === "USD" && listing.priceCents === 250_000_000));

  const edited = await request(`/api/publicaciones/${saleListingId}`, {
    method: "PATCH",
    body: { priceCents: 455_000_000, currency: "MXN", expectedPriceCents: 450_500_000, expectedCurrency: "MXN" },
  });
  const stale = await request(`/api/publicaciones/${saleListingId}`, {
    method: "PATCH",
    body: { priceCents: 456_000_000, currency: "MXN", expectedPriceCents: 450_500_000, expectedCurrency: "MXN" },
  });
  check("edición comercial persistente y concurrencia protegida", edited.status === 200 && stale.status === 409);

  const activated = await request(`/api/publicaciones/${rentListingId}/estado`, {
    method: "PATCH", body: { expectedStatus: "borrador", status: "activa", reason: null },
  });
  check("activar publicación de renta", activated.status === 200);

  const assigned = await request(`/api/propiedades/${propertyId}/asignaciones`, { method: "POST", body: { userId: advisorId } });
  const foreignAdvisor = await request(`/api/propiedades/${propertyId}/asignaciones`, { method: "POST", body: { userId: foreignId } });
  check("asignación usa userId y rechaza miembros externos", assigned.status === 201 && foreignAdvisor.status === 422);

  const patchPhysical = await request(`/api/propiedades/${propertyId}`, {
    method: "PATCH", body: { property: { city: "Rosarito", description: "Descripción editada y persistida" } },
  });
  check("editar datos físicos", patchPhysical.status === 200);

  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=", "base64");
  const form = new FormData();
  form.append("file", new Blob([png], { type: "image/png" }), "propiedad.png");
  form.append("altText", "Fachada de prueba");
  const uploaded = await request(`/api/propiedades/${propertyId}/fotos`, { method: "POST", form });
  check("subir fotografía real", uploaded.status === 201 || uploaded.status === 200);
  photoId = uploaded.data.photo.id;
  loaded = (await request(`/api/propiedades/${propertyId}`)).data.property;
  check("fotografía persistida al recargar", loaded.photos.some((photo) => photo.id === photoId));
  const privateMedia = await fetch(`${base}${loaded.photos[0].url}`);
  check("fotografía no es pública", privateMedia.status === 401 || privateMedia.status === 404);

  const party = await request("/api/partes", { method: "POST", body: { name: `Titular E2E ${suffix}`, kind: "fisica" } });
  check("crear titular real", party.status === 201);
  const ownerAssigned = await request(`/api/propiedades/${propertyId}/titulares`, {
    method: "POST", body: { parteId: party.data.parte.id, ownershipPercent: 100, validFrom: "2026-01-01", validTo: null },
  });
  loaded = (await request(`/api/propiedades/${propertyId}`)).data.property;
  check("titular asignado y persistido", ownerAssigned.status === 201 && loaded.owners.some((owner) => owner.parteId === party.data.parte.id));
  const ownerRemoved = await request(`/api/propiedades/${propertyId}/titulares/${party.data.parte.id}`, { method: "DELETE" });
  check("retirar titular", ownerRemoved.status === 200);
  const photoRemoved = await request(`/api/fotos/${photoId}`, { method: "DELETE" });
  loaded = (await request(`/api/propiedades/${propertyId}`)).data.property;
  check("eliminar fotografía y persistir", photoRemoved.status === 200 && !loaded.photos.some((photo) => photo.id === photoId));

  const unassigned = await request("/api/propiedades", {
    method: "POST",
    body: {
      property: { code: `NOASN-${suffix}`, type: "local", address: "Calle sin asignar", city: "Mexicali", neighborhood: "Centro" },
      listing: { operation: "venta", priceCents: 900_000_000, currency: "MXN" },
    },
  });
  unassignedId = unassigned.data.id;
  check("propiedad ajena oculta al asesor", (await request(`/api/propiedades/${foreignPropertyId}`, { cookie: advisorCookie })).status === 404);
  check("propiedad de otro tenant oculta al owner", (await request(`/api/propiedades/${foreignPropertyId}`)).status === 404);
  check("asesor no edita publicación", (await request(`/api/publicaciones/${saleListingId}`, {
    cookie: advisorCookie, method: "PATCH",
    body: { priceCents: 1, currency: "MXN", expectedPriceCents: 455_000_000, expectedCurrency: "MXN" },
  })).status === 403);
  check("asesor edita propiedad asignada", (await request(`/api/propiedades/${propertyId}`, {
    cookie: advisorCookie, method: "PATCH", body: { property: { areaM2: 185 } },
  })).status === 200);
  check("asesor no edita propiedad sin asignar", (await request(`/api/propiedades/${unassignedId}`, {
    cookie: advisorCookie, method: "PATCH", body: { property: { areaM2: 100 } },
  })).status === 404);

  loaded = (await request(`/api/propiedades/${propertyId}`)).data.property;
  check("validación final tras recarga", loaded.city === "Rosarito" && loaded.areaM2 === 185
    && loaded.description === "Descripción editada y persistida"
    && loaded.listings.find((listing) => listing.id === saleListingId).priceCents === 455_000_000
    && loaded.assignments.some((assignment) => assignment.userId === advisorId));

  if (process.env.E2E_BROWSER === "1") {
    const { chromium } = await import("playwright");
    const systemChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const browser = await chromium.launch({ headless: true, ...(existsSync(systemChrome) ? { executablePath: systemChrome } : {}) });
    try {
      const context = await browser.newContext();
      context.setDefaultTimeout(120000);
      context.setDefaultNavigationTimeout(180000);
      await context.addCookies(ownerCookie.split("; ").map((pair) => {
        const index = pair.indexOf("=");
        return { name: pair.slice(0, index), value: pair.slice(index + 1), url: base };
      }));
      const page = await context.newPage();
      await page.goto(`${base}/properties`, { waitUntil: "domcontentloaded" });
      await page.getByText("Casa en Centro E2E, Rosarito", { exact: true }).first().waitFor({ timeout: 120000 });
      check("UI muestra propiedad persistida con monedas independientes", await page.getByText(/\$[\d,]+ USD/).first().isVisible());
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByText("Casa en Centro E2E, Rosarito", { exact: true }).first().waitFor({ timeout: 120000 });
      check("UI conserva propiedad después de recargar", await page.getByText("Casa en Centro E2E, Rosarito", { exact: true }).first().isVisible());

      const uiCode = `UI-${suffix}`;
      const uiTitle = `Casa en UI ${suffix}, Tijuana`;
      await page.getByRole("button", { name: "Registrar propiedad" }).first().click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Código interno *").fill(uiCode);
      await dialog.getByLabel("Ciudad *").fill("Tijuana");
      await dialog.getByLabel("Colonia *").fill(`UI ${suffix}`);
      await dialog.getByLabel("Dirección completa *").fill(`Avenida UI ${suffix}`);
      await dialog.getByLabel("Precio *").fill("123456.78");
      await dialog.getByLabel("Moneda").selectOption("USD");
      await dialog.getByRole("button", { name: "Añadir publicación" }).click();
      await dialog.getByLabel("Operación").nth(1).selectOption("Renta");
      await dialog.getByLabel("Precio *").nth(1).fill("9500.50");
      await dialog.getByLabel("Moneda").nth(1).selectOption("MXN");
      await dialog.locator('input[type="file"]').setInputFiles({ name: "fachada-ui.png", mimeType: "image/png", buffer: png });
      await dialog.getByRole("button", { name: "Registrar propiedad" }).click();
      await dialog.waitFor({ state: "hidden", timeout: 120000 });
      await page.getByText(uiTitle, { exact: true }).first().waitFor({ timeout: 120000 });
      check("UI crea propiedad real con venta USD y renta MXN", await page.getByText(uiTitle, { exact: true }).first().isVisible());
      const uiProperties = (await request("/api/propiedades")).data.properties;
      const uiProperty = uiProperties.find((item) => item.code === uiCode);
      check("UI persiste ambas publicaciones y la fotografía", Boolean(uiProperty)
        && uiProperty.listings.length === 2
        && uiProperty.listings.some((listing) => listing.operation === "venta" && listing.currency === "USD" && listing.priceCents === 12_345_678)
        && uiProperty.listings.some((listing) => listing.operation === "renta" && listing.currency === "MXN" && listing.priceCents === 950_050)
        && uiProperty.photos.length === 1);
    } finally {
      await browser.close();
    }
  }

  console.log(`Propiedades E2E: ${checks} comprobaciones correctas en zorro_test.`);
} finally {
  await sql.end();
}

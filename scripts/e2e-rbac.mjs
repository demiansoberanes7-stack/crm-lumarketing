/** Regresión HTTP real de RBAC por organización contra PostgreSQL aislada. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import postgres from "postgres";

const base = process.env.APP_BASE_URL ?? "http://localhost:3000";
const host = new URL(base).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host) && process.env.E2E_ALLOW_REMOTE !== "1") {
  throw new Error("La prueba sólo corre contra local salvo E2E_ALLOW_REMOTE=1");
}
if (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).pathname !== "/zorro_test") {
  throw new Error("Esta prueba requiere DATABASE_URL apuntando a la base aislada zorro_test");
}

const sql = postgres(process.env.DATABASE_URL, { max: 2 });
const suffix = Date.now().toString(36);
const password = "password-e2e-123";
const passwordHash = await hashPassword(password);
const jars = { owner: "", advisor: "", advisor2: "", advisor2Owner: "", foreign: "" };
let checks = 0;

function check(name, condition) {
  assert.ok(condition, name);
  checks += 1;
  console.log(`OK ${name}`);
}

async function request(path, { method = "GET", body, cookie = jars.owner, jar = "owner" } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      origin: base,
      ...(cookie ? { cookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) jars[jar] = cookies.map((item) => item.split(";")[0]).join("; ");
  const text = await response.text();
  const contentType = response.headers.get("content-type") ?? "";
  const data = contentType.includes("application/json")
    ? JSON.parse(text)
    : null;
  return { status: response.status, data, text };
}

function pageIsNotFound(response) {
  return response.status === 404 ||
    response.text.includes("NEXT_HTTP_ERROR_FALLBACK;404") ||
    response.text.includes('<meta name="next-error" content="not-found"');
}

async function createUser(email, name, organizationName, role = "owner", jar = "owner", organizationId = randomUUID()) {
  const userId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${userId}, ${name}, ${email}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash}, now(), now())`;
    if (role === "owner") {
      await tx`INSERT INTO organization (id, name, slug, created_at)
        VALUES (${organizationId}, ${organizationName}, ${`e2e-rbac-${suffix}-${userId.slice(0, 8)}`}, now())`;
    }
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${organizationId}, ${userId}, ${role}, now())`;
  });
  const login = await request("/api/auth/sign-in/email", {
    method: "POST",
    cookie: "",
    jar,
    body: { email, password },
  });
  check(`login ${email} (${login.status} ${JSON.stringify(login.data)})`, login.status === 200);
  return { userId, organizationId };
}

async function snapshot(cookie = jars.owner, jar = "owner") {
  const result = await request("/api/settings/roles", { cookie, jar });
  check("lectura de matriz RBAC", result.status === 200 && result.data?.persisted === true);
  return result.data;
}

async function saveMatrix(matrix, cookie = jars.owner, jar = "owner") {
  return request("/api/settings/roles", { method: "PUT", cookie, jar, body: matrix });
}

function withAdvisorPermission(matrix, module, action, value) {
  const next = structuredClone(matrix);
  next.asesor[module][action] = value;
  return next;
}

let owner;
let advisor;
let advisor2;
let foreign;
let originalMatrix;

try {
  let unauthenticatedStatus = 0;
  for (let attempt = 0; attempt < 90 && unauthenticatedStatus !== 401; attempt += 1) {
    const probe = await fetch(`${base}/api/settings/roles`);
    unauthenticatedStatus = probe.status;
    await probe.arrayBuffer();
    if (unauthenticatedStatus !== 401) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  check("RBAC requiere sesión", unauthenticatedStatus === 401);
  await sql`DELETE FROM rate_limit_bucket WHERE key LIKE '/sign-in/email:%' OR key LIKE '/sign-up/email:%'`;

  owner = await createUser(`owner-rbac-${suffix}@zorro.test`, "Owner RBAC E2E", `RBAC ${suffix}`);
  advisor = await createUser(
    `advisor-rbac-${suffix}@zorro.test`,
    "Asesor RBAC E2E",
    `RBAC ${suffix}`,
    "member",
    "advisor",
    owner.organizationId,
  );
  advisor2 = await createUser(
    `advisor2-rbac-${suffix}@zorro.test`,
    "Asesor 2 RBAC E2E",
    `RBAC ${suffix}`,
    "member",
    "advisor2",
    owner.organizationId,
  );
  foreign = await createUser(
    `foreign-rbac-${suffix}@zorro.test`,
    "Owner ajeno RBAC",
    `RBAC ajeno ${suffix}`,
    "owner",
    "foreign",
  );

  originalMatrix = (await snapshot()).matrix;
  check(
    `matriz inicial conserva defaults (${originalMatrix.asesor.propiedades.view}/${originalMatrix.asesor.propiedades.create}/${originalMatrix.asesor.roles.view})`,
    originalMatrix.asesor.propiedades.view && !originalMatrix.asesor.propiedades.create && !originalMatrix.asesor.roles.view,
  );
  check("listado operativo de miembros sigue disponible", (await request("/api/members", { cookie: jars.advisor, jar: "advisor" })).status === 200);

  const deniedEdit = await saveMatrix(originalMatrix, jars.advisor, "advisor");
  check("asesor no edita la matriz", deniedEdit.status === 403 && deniedEdit.data?.error?.code === "forbidden");

  const deniedProperty = await request("/api/propiedades", {
    cookie: jars.advisor,
    jar: "advisor",
    method: "POST",
    body: {
      property: { code: `RBAC-NO-${suffix}`, type: "casa", address: "No permitida", city: "Tijuana", neighborhood: "Centro" },
      listing: { operation: "venta", priceCents: 100_000_000, currency: "MXN" },
    },
  });
  check("asesor no crea propiedad sin permiso inicial", deniedProperty.status === 403);

  let matrix = withAdvisorPermission(originalMatrix, "propiedades", "create", true);
  let saved = await saveMatrix(matrix);
  check("owner persiste matriz de permisos", saved.status === 200 && saved.data?.persisted === true);
  const property = await request("/api/propiedades", {
    cookie: jars.advisor,
    jar: "advisor",
    method: "POST",
    body: {
      property: { code: `RBAC-${suffix}`, type: "casa", address: `Calle RBAC ${suffix}`, city: "Tijuana", neighborhood: "Centro" },
      listing: { operation: "venta", priceCents: 100_000_000, currency: "MXN" },
    },
  });
  check("asesor crea propiedad cuando el permiso se habilita", property.status === 201);

  matrix = withAdvisorPermission(matrix, "propiedades", "create", false);
  saved = await saveMatrix(matrix);
  check("owner revoca creación de propiedad", saved.status === 200 && !saved.data.matrix.asesor.propiedades.create);
  const afterSave = await snapshot(jars.advisor, "advisor");
  check("asesor lee la matriz persistida", afterSave.matrix.asesor.propiedades.create === false);
  check("API bloquea creación de propiedad", (await request("/api/propiedades", {
    cookie: jars.advisor,
    jar: "advisor",
    method: "POST",
    body: {
      property: { code: `RBAC-NO-${suffix}`, type: "casa", address: "No permitida", city: "Tijuana", neighborhood: "Centro" },
      listing: { operation: "venta", priceCents: 1, currency: "MXN" },
    },
  })).status === 403);

  matrix = withAdvisorPermission(matrix, "propiedades", "view", false);
  saved = await saveMatrix(matrix);
  check("ocultar módulo persiste", saved.status === 200 && saved.data.matrix.asesor.propiedades.view === false);
  check("API de propiedades bloquea lectura", (await request("/api/propiedades", { cookie: jars.advisor, jar: "advisor" })).status === 403);
  const deniedPropertiesPage = await request("/properties", { cookie: jars.advisor, jar: "advisor" });
  check(
    `página de propiedades bloquea acceso directo (${deniedPropertiesPage.status})`,
    pageIsNotFound(deniedPropertiesPage) && !deniedPropertiesPage.text.includes("Catálogo de Propiedades"),
  );

  for (const [module, path] of [
    ["prospectos", "/api/pipeline/board"],
    ["agenda", "/api/visitas"],
    ["rentas", "/api/rentas/contratos"],
    ["expedientes", "/api/expedientes"],
    ["reportes", "/api/reportes"],
    ["configuracion", "/api/settings/business"],
  ]) {
    matrix = withAdvisorPermission(matrix, module, "view", false);
  }
  saved = await saveMatrix(matrix);
  check("owner restringe módulos del asesor", saved.status === 200);
  for (const [module, path] of [
    ["prospectos", "/api/pipeline/board"],
    ["agenda", "/api/visitas"],
    ["rentas", "/api/rentas/contratos"],
    ["expedientes", "/api/expedientes"],
    ["reportes", "/api/reportes"],
    ["configuracion", "/api/settings/business"],
  ]) {
    check(`${module} bloquea lectura del asesor`, (await request(path, { cookie: jars.advisor, jar: "advisor" })).status === 403);
  }
  check("owner conserva bypass total", (await request("/api/propiedades")).status === 200 && (await request("/api/reportes")).status === 200);
  check("matriz sigue disponible para conocer permisos", (await request("/api/settings/roles", { cookie: jars.advisor, jar: "advisor" })).status === 200);

  matrix = withAdvisorPermission(matrix, "roles", "view", false);
  await saveMatrix(matrix);
  const deniedRolesPage = await request("/settings/roles", { cookie: jars.advisor, jar: "advisor" });
  check("página de roles bloquea acceso directo", pageIsNotFound(deniedRolesPage));

  const selfChange = await request(`/api/members/${owner.userId}/role`, { method: "PATCH", body: { role: "asesor" } });
  check("owner no cambia su propio rol", selfChange.status === 409 && selfChange.data?.error?.code === "self_role_change");
  const foreignTarget = await request(`/api/members/${foreign.userId}/role`, { method: "PATCH", body: { role: "asesor" } });
  check("no asigna rol a usuario de otro tenant", foreignTarget.status === 404);

  const promoted = await request(`/api/members/${advisor.userId}/role`, { method: "PATCH", body: { role: "administrador" } });
  check("owner promueve asesor a administrador", promoted.status === 200 && promoted.data?.changed === true);
  const ownerTarget = await request(`/api/members/${owner.userId}/role`, { method: "PATCH", cookie: jars.advisor, jar: "advisor", body: { role: "asesor" } });
  check("rol del owner queda protegido", ownerTarget.status === 409 && ownerTarget.data?.error?.code === "owner_protected");
  const replay = await request(`/api/members/${advisor.userId}/role`, { method: "PATCH", body: { role: "administrador" } });
  check("reasignar el mismo rol es idempotente", replay.status === 200 && replay.data?.changed === false);
  check("administrador puede abrir Roles", (await request("/settings/roles", { cookie: jars.advisor, jar: "advisor" })).status === 200);
  check("administrador puede leer módulos antes restringidos", (await request("/api/propiedades", { cookie: jars.advisor, jar: "advisor" })).status === 200);

  const adminAssign = await request(`/api/members/${advisor2.userId}/role`, {
    method: "PATCH",
    cookie: jars.advisor,
    jar: "advisor",
    body: { role: "administrador" },
  });
  check("administrador asigna rol a otro integrante", adminAssign.status === 200 && adminAssign.data?.role === "administrador");
  const demoted = await request(`/api/members/${advisor2.userId}/role`, {
    method: "PATCH",
    cookie: jars.advisor,
    jar: "advisor",
    body: { role: "asesor" },
  });
  check("administrador devuelve integrante a asesor", demoted.status === 200 && demoted.data?.role === "asesor");

  const invalidMatrix = structuredClone(originalMatrix);
  delete invalidMatrix.asesor.dashboard;
  const invalid = await saveMatrix(invalidMatrix);
  check("rechaza matriz incompleta", invalid.status === 422);

  const contradictory = structuredClone(originalMatrix);
  contradictory.asesor.propiedades.view = false;
  contradictory.asesor.propiedades.create = true;
  contradictory.asesor.propiedades.edit = true;
  const normalized = await saveMatrix(contradictory);
  check("normaliza acciones cuando Ver está desactivado", normalized.status === 200 && !normalized.data.matrix.asesor.propiedades.view && !normalized.data.matrix.asesor.propiedades.create && !normalized.data.matrix.asesor.propiedades.edit);

  const foreignBefore = (await snapshot(jars.foreign, "foreign")).matrix;
  const foreignChanged = structuredClone(foreignBefore);
  foreignChanged.asesor.dashboard.view = false;
  check("tenant ajeno persiste su propia matriz", (await saveMatrix(foreignChanged, jars.foreign, "foreign")).status === 200);
  const ownerAfterForeign = (await snapshot()).matrix;
  check("matrices quedan aisladas por organización", ownerAfterForeign.asesor.dashboard.view === true && foreignChanged.asesor.dashboard.view === false);

  const reset = await request("/api/settings/roles", { method: "POST", body: {} });
  check("owner restaura defaults", reset.status === 200 && reset.data.matrix.asesor.propiedades.view && !reset.data.matrix.asesor.propiedades.create && !reset.data.matrix.asesor.roles.view);
  const resetAdvisorOnly = structuredClone(reset.data.matrix);
  resetAdvisorOnly.administrador.reportes.view = false;
  await saveMatrix(resetAdvisorOnly);
  const roleReset = await request("/api/settings/roles", { method: "POST", body: { role: "asesor" } });
  check("restauración por rol conserva el otro rol", roleReset.status === 200 && !roleReset.data.matrix.administrador.reportes.view && !roleReset.data.matrix.asesor.propiedades.create);

  const [permissionRows] = await sql`SELECT count(*)::int AS n FROM organization_role_permission WHERE organization_id = ${owner.organizationId}`;
  check("persiste una fila por rol y módulo", permissionRows?.n === 20);
  const [auditRows] = await sql`SELECT count(*)::int AS n FROM acceso_bitacora WHERE organization_id = ${owner.organizationId} AND action LIKE 'permission_%'`;
  check("audita cambios reales de permisos", Number(auditRows?.n ?? 0) > 0);
  const [roleAudit] = await sql`SELECT count(*)::int AS n FROM acceso_bitacora WHERE organization_id = ${owner.organizationId} AND action = 'role_change'`;
  check("audita cambios de rol", Number(roleAudit?.n ?? 0) >= 3);

  const statusPath = (userId) => `/api/members/${userId}/status`;
  const missingReason = await request(statusPath(advisor.userId), {
    method: "PATCH",
    body: { suspended: true, reason: "   " },
  });
  check("suspensión exige motivo", missingReason.status === 422);
  const foreignSuspension = await request(statusPath(foreign.userId), {
    method: "PATCH",
    body: { suspended: true, reason: "Prueba de aislamiento" },
  });
  check("no suspende membresía de otro tenant", foreignSuspension.status === 404);
  const ownerSuspension = await request(statusPath(owner.userId), {
    method: "PATCH",
    body: { suspended: true, reason: "Prueba de protección" },
  });
  check("owner no puede suspenderse", ownerSuspension.status === 409 && ownerSuspension.data?.error?.code === "self_status_change");
  const protectedOwner = await request(statusPath(owner.userId), {
    method: "PATCH",
    cookie: jars.advisor,
    jar: "advisor",
    body: { suspended: true, reason: "Prueba de protección" },
  });
  check("administrador no suspende al owner", protectedOwner.status === 409 && protectedOwner.data?.error?.code === "owner_protected");

  const backToAdvisor = await request(`/api/members/${advisor.userId}/role`, {
    method: "PATCH",
    body: { role: "asesor" },
  });
  check("asesor vuelve a rol operativo antes de suspensión", backToAdvisor.status === 200 && backToAdvisor.data?.role === "asesor");
  const revokedAdvisorCookie = jars.advisor;
  const suspended = await request(statusPath(advisor.userId), {
    method: "PATCH",
    body: { suspended: true, reason: "Suspensión temporal E2E" },
  });
  check("owner suspende membresía por organización", suspended.status === 200 && suspended.data?.changed === true && suspended.data?.suspended === true);
  const replaySuspension = await request(statusPath(advisor.userId), {
    method: "PATCH",
    body: { suspended: true, reason: "Suspensión temporal E2E" },
  });
  check("suspensión repetida es idempotente", replaySuspension.status === 200 && replaySuspension.data?.changed === false);
  const roster = await request("/api/members");
  const suspendedRow = roster.data?.members?.find((member) => member.userId === advisor.userId);
  check("listado refleja membresía suspendida", roster.status === 200 && Boolean(suspendedRow?.suspendedAt));
  check("sesión existente de la organización es revocada", (await request("/api/members", { cookie: revokedAdvisorCookie })).status === 401);
  const deniedLogin = await request("/api/auth/sign-in/email", {
    method: "POST",
    cookie: "",
    jar: "advisor",
    body: { email: `advisor-rbac-${suffix}@zorro.test`, password },
  });
  check(`login denegado con todas las membresías suspendidas (${deniedLogin.status} ${JSON.stringify(deniedLogin.data)})`, deniedLogin.status === 403);
  const suspendedAssignment = await request(`/api/propiedades/${property.data.id}/asignaciones`, {
    method: "POST",
    body: { userId: advisor.userId },
  });
  check("no asigna propiedad a asesor suspendido", suspendedAssignment.status === 422 && suspendedAssignment.data?.error?.code === "advisor_not_member");
  const [revokedSessions] = await sql`SELECT count(*)::int AS n FROM session WHERE user_id = ${advisor.userId}`;
  check("suspensión elimina sesiones revocadas", revokedSessions?.n === 0);

  const reactivated = await request(statusPath(advisor.userId), {
    method: "PATCH",
    body: { suspended: false, reason: "" },
  });
  check("owner reactiva membresía", reactivated.status === 200 && reactivated.data?.changed === true && reactivated.data?.suspended === false);
  const restoredLogin = await request("/api/auth/sign-in/email", {
    method: "POST",
    cookie: "",
    jar: "advisor",
    body: { email: `advisor-rbac-${suffix}@zorro.test`, password },
  });
  check("reactivación restaura el login", restoredLogin.status === 200);
  check("sesión revocada no se recupera al reactivar", (await request("/api/members", { cookie: revokedAdvisorCookie })).status === 401);

  await sql`INSERT INTO member (id, organization_id, user_id, role, created_at)
    VALUES (${randomUUID()}, ${foreign.organizationId}, ${advisor2.userId}, 'member', now())`;
  const foreignActive = await request("/api/auth/organization/set-active", {
    method: "POST",
    cookie: jars.advisor2,
    jar: "advisor2",
    body: { organizationId: foreign.organizationId },
  });
  check("integrante multi-tenant activa su otra organización", foreignActive.status === 200);
  const ownerLogin = await request("/api/auth/sign-in/email", {
    method: "POST",
    cookie: "",
    jar: "advisor2Owner",
    body: { email: `advisor2-rbac-${suffix}@zorro.test`, password },
  });
  check("segunda sesión entra por la organización activa disponible", ownerLogin.status === 200);
  const revokedOwnerCookie = jars.advisor2Owner;
  const suspendedMultiTenant = await request(statusPath(advisor2.userId), {
    method: "PATCH",
    body: { suspended: true, reason: "Suspensión sólo en organización principal" },
  });
  check("se suspende sólo una membresía multi-tenant", suspendedMultiTenant.status === 200);
  check("sesión de otro tenant permanece válida", (await request("/api/members", { cookie: jars.advisor2, jar: "advisor2" })).status === 200);
  check("sesión del tenant suspendido es revocada", (await request("/api/members", { cookie: revokedOwnerCookie })).status === 401);
  const foreignSessionCount = await sql`SELECT count(*)::int AS n FROM session WHERE user_id = ${advisor2.userId} AND active_organization_id = ${foreign.organizationId}`;
  check("revocación conserva sesión activa de otro tenant", foreignSessionCount[0]?.n === 1);
  const multiTenantLogin = await request("/api/auth/sign-in/email", {
    method: "POST",
    cookie: "",
    jar: "advisor2",
    body: { email: `advisor2-rbac-${suffix}@zorro.test`, password },
  });
  check("suspensión no prohibe entrar al tenant activo", multiTenantLogin.status === 200);
  check("tenant ajeno sigue operativo", (await request("/api/settings/roles", { cookie: jars.foreign, jar: "foreign" })).status === 200);
  await request(statusPath(advisor2.userId), {
    method: "PATCH",
    body: { suspended: false, reason: "" },
  });

  const [suspensionAudit] = await sql`SELECT count(*)::int AS n FROM acceso_bitacora
    WHERE organization_id = ${owner.organizationId} AND action IN ('member_suspend', 'member_activate')`;
  check("audita suspensión y reactivación", Number(suspensionAudit?.n ?? 0) >= 4);

  console.log(`RBAC E2E: ${checks} comprobaciones correctas en zorro_test.`);
} finally {
  await sql.end();
}

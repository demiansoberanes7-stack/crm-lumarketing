/**
 * E2E de las puertas que deben seguir cerradas: rutas internas de acceso, datos
 * de otro negocio por id, claves que sobreviven a un cambio de contraseña,
 * avisos con dirección inventada, servidores de correo internos y lo que
 * `/api/health` cuenta a un desconocido.
 *
 * La app debe correr en localhost con ALLOW_SIGNUP=true. Necesita DATABASE_URL
 * para comprobar que nada cambió. Crea sus propios negocios de prueba.
 */
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) {
  throw new Error("e2e-seguridad solo puede ejecutarse contra localhost");
}
const sql = postgres(process.env.DATABASE_URL, { max: 1 });

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}
const PASSWORD = "password-e2e-123";
const run = Date.now().toString(36);
const emailOf = (name) => `${name}-${run}@e2e.test`;

function browserSession() {
  const jar = new Map();
  return async (path, method = "GET", data) => {
    const res = await fetch(BASE + path, {
      method,
      redirect: "manual",
      headers: { origin: BASE, "content-type": "application/json", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    for (const item of res.headers.getSetCookie()) {
      const [pair] = item.split(";");
      jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* sin JSON */ }
    return { status: res.status, text, json };
  };
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${res.text.slice(0, 300)}`);
  return res.json;
};
const entrar = async (name, password = PASSWORD) => {
  const session = browserSession();
  must(`entrar ${name}`, await session("/api/auth/sign-in/email", "POST", { email: emailOf(name), password }));
  return session;
};
const negocio = async (name) => {
  const session = browserSession();
  const alta = () => session("/api/auth/sign-up/email", "POST", { email: emailOf(name), password: PASSWORD, name });
  let res = await alta();
  // Tres altas por cada 10 s entre todos: los recorridos anteriores pudieron gastarlas.
  if (res.status === 429) {
    await new Promise((resolve) => setTimeout(resolve, 11_000));
    res = await alta();
  }
  must("alta", res);
  must("negocio", await session("/api/auth/organization", "POST", { name: `Seguridad ${name} ${run}` }));
  return { call: session, org: must("organización", await session("/api/settings/organizations")).organizations[0].id };
};

const ana = await negocio("ana");
const beto = await negocio("beto");
for (const [name, role] of [["admin", "admin"], ["asesor", "member"]]) {
  must(name, await ana.call("/api/settings/team", "POST", { name, email: emailOf(name), password: PASSWORD, role }));
}
const admin = await entrar("admin");
const asesor = await entrar("asesor");
const { members } = must("miembros", await ana.call("/api/settings/team"));
const memberId = (name) => members.find((member) => member.email === emailOf(name)).id;

// ── Rutas internas de la librería de acceso ──
const fotoEquipo = async () => JSON.stringify(await sql`
  select o.name, o.metadata, m.id, m.role from organization o join member m on m.organization_id = o.id where o.id = ${ana.org} order by m.id`);
const antes = await fotoEquipo();
const internas = [
  [ana.call, "/organization/delete", { organizationId: ana.org }],
  [admin, "/organization/update", { organizationId: ana.org, data: { name: "Cambiado", metadata: {} } }],
  [admin, "/organization/update-member-role", { organizationId: ana.org, memberId: memberId("asesor"), role: "admin" }],
  [admin, "/organization/remove-member", { organizationId: ana.org, memberIdOrEmail: memberId("asesor") }],
  [admin, "/organization/invite-member", { organizationId: ana.org, email: emailOf("nadie"), role: "admin" }],
  [asesor, "/organization/get-full-organization"],
  [asesor, "/organization/list-members"],
  [asesor, "/change-password", { currentPassword: PASSWORD, newPassword: "otra-clave-123" }],
  [asesor, "/update-user", { name: "Otro" }],
];
for (const [session, path, body] of internas) {
  const res = await session(`/api/auth${path}`, body ? "POST" : "GET", body);
  check(`cerrada: ${path}`, res.status === 404, [res.status, res.text]);
}
check("el negocio y su equipo siguen igual", (await fotoEquipo()) === antes, null);
check("la sesión sigue funcionando", (await asesor("/api/auth/get-session")).json?.user?.email === emailOf("asesor"), null);

// ── Otro negocio con el id exacto ──
const contacto = must("contacto", await ana.call("/api/contacts", "POST", { name: "SECRETO Ana", phone: "6641239901" })).contact.id;
const propiedad = must("propiedad", await ana.call("/api/catalog", "POST", { name: "SECRETO casa", tipo: "inmueble", price: 100_000 }));
const propiedadId = (propiedad.item ?? propiedad.product ?? propiedad).id;
const deuda = must("deuda", await ana.call("/api/debts", "POST", {
  creditor: "SECRETO", concept: "SECRETO", originalAmount: 1000, paymentAmount: 100, frequency: "monthly", nextPaymentDate: "2027-01-10",
}));
const deudaId = (deuda.debt ?? deuda).id;
const fotoDatos = async () => JSON.stringify([
  await sql`select * from contact where organization_id = ${ana.org} order by id`,
  await sql`select * from company_debt where organization_id = ${ana.org} order by id`,
]);
const datosAntes = await fotoDatos();
for (const [path, body] of [[`/api/contacts/${contacto}`, { name: "HACK" }], [`/api/catalog/${propiedadId}`, { name: "HACK" }], [`/api/debts/${deudaId}`, { concept: "HACK" }]]) {
  for (const method of path.startsWith("/api/debts") ? ["PATCH", "DELETE"] : ["GET", "PATCH", "DELETE"]) {
    const res = await beto.call(path, method, method === "GET" ? undefined : body);
    check(`otro negocio no usa ${method} ${path.replace(/\/[^/]+$/, "/…")}`, [403, 404].includes(res.status) && !res.text.includes("SECRETO"), [res.status, res.text]);
  }
}
check("los datos de Ana no cambiaron", (await fotoDatos()) === datosAntes, null);

// ── Claves personales tras cambiar la contraseña ──
const sitio = must("sitio", await ana.call("/api/settings/integrations", "POST", { siteUrl: "https://sitio.example.test" }));
const panel = (key) => fetch(`${BASE}/api/connect/v1/panel`, { headers: { "x-lumark-user-token": key } }).then((res) => res.status);
const claveDe = async (session) => must("clave", await session(`/api/connect/user-token?integration=${sitio.credentials.integrationId}&redirect=1`)).token;
const claveAna = sitio.credentials.apiKey;
const claveAsesor = await claveDe(asesor);
check("la clave llega en el cuerpo y sirve", (await panel(claveAna)) === 200 && (await panel(claveAsesor)) === 200, null);
must("cambio por el dueño", await ana.call("/api/settings/team", "PATCH", { memberId: memberId("asesor"), password: "nueva-clave-456" }));
check("al cambiarla el dueño, la clave vieja deja de servir", (await panel(claveAsesor)) === 401, await panel(claveAsesor));
check("la clave de otra persona no se toca", (await panel(claveAna)) === 200, null);
const mal = await ana.call("/api/account/password", "POST", { currentPassword: "equivocada", newPassword: "nueva-clave-789" });
check("con la contraseña actual equivocada no se corta nada", mal.status === 422 && (await panel(claveAna)) === 200, mal.text);
must("cambio propio", await ana.call("/api/account/password", "POST", { currentPassword: PASSWORD, newPassword: "nueva-clave-789" }));
check("al cambiarla uno mismo, también", (await panel(claveAna)) === 401, null);
check("y una clave nueva funciona", (await panel(await claveDe(ana.call))) === 200, null);

// ── Avisos con dirección inventada ──
const contadores = async () => Number((await sql`select count(*) from rate_limit_bucket where key like 'webhook:waha:%'`)[0].count);
const filas = await contadores();
const estados = await Promise.all(Array.from({ length: 200 }, (_, i) =>
  fetch(`${BASE}/api/webhooks/waha/inventado-${run}-${i}`, { method: "POST", body: "{}" }).then(async (res) => { await res.text(); return res.status; })));
check("200 direcciones inventadas ocupan un solo contador", (await contadores()) - filas <= 1, (await contadores()) - filas);
check("y se frenan juntas", estados.includes(429), [...new Set(estados)]);

// ── Servidores de correo ──
const cuenta = { email: "ventas@e2e.test", username: "ventas@e2e.test", password: "secreta", imapHost: "imap.e2e.test", imapPort: 993, smtpHost: "smtp.e2e.test", smtpPort: 465 };
for (const [name, change] of [["una IP interna", { imapHost: "127.0.0.1" }], ["localhost", { smtpHost: "localhost" }], ["un puerto que no es de correo", { imapPort: 5432 }]]) {
  const res = await ana.call("/api/email/accounts", "POST", { ...cuenta, ...change });
  check(`correo rechaza ${name}`, res.status === 422 && res.json.error.code === "mail_host_refused", res.text);
}
const cuentaId = must("cuenta", await ana.call("/api/email/accounts", "POST", cuenta)).accountId;
check("tampoco se cambia después", (await ana.call(`/api/email/accounts/${cuentaId}`, "PATCH", { ...cuenta, smtpHost: "10.0.0.1" })).status === 422, null);
// Una cuenta guardada antes de esta regla se frena al conectar.
await sql`update email_account set imap_host = '127.0.0.1', imap_port = 143 where id = ${cuentaId}`;
const prueba = await ana.call(`/api/email/accounts/${cuentaId}/test`, "POST");
check("ni se conecta con una guardada antes", prueba.status === 422 && prueba.json.error.code === "mail_host_refused", prueba.text);

// ── Prueba de Analytics ──
check("un asesor no prueba credenciales de Analytics", (await (await entrar("asesor", "nueva-clave-456"))("/api/analytics/ga4/test", "POST", {})).status === 403, null);

// ── Estado público ──
const publico = await fetch(`${BASE}/api/health`).then((res) => res.json());
check("health público solo dice si funciona", JSON.stringify(Object.keys(publico).sort()) === '["ok","workers"]', publico);
check("a otro negocio tampoco le cuenta más", (await beto.call("/api/health")).json.version === undefined, null);
const [{ user_id: dueno }] = await sql`select m.user_id from member m join organization o on o.id = m.organization_id where m.role = 'owner' order by o.created_at, o.id limit 1`;
const [{ id: anaId }] = await sql`select id from "user" where email = ${emailOf("ana")}`;
// En una base ya usada el propietario de la instancia es otra cuenta.
check("al propietario de la instancia sí", Boolean((await ana.call("/api/health")).json.version) === (dueno === anaId), null);

await sql.end();
console.log(failures ? `\n${failures} fallos` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

/** Regresión de expedientes contra la app real y una BD aislada.
 * DATABASE_URL debe apuntar a zorro_test. Ejercita el mismo flujo que la UI:
 * crear expediente → subir PDF → crear carpeta → subir dentro → eliminar.
 */
import assert from "node:assert/strict";
import postgres from "postgres";

const base = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).pathname !== "/zorro_test") throw new Error("Esta prueba requiere la base aislada zorro_test");
const hostBase = new URL(base).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(hostBase) && process.env.E2E_ALLOW_REMOTE !== "1")
  throw new Error(`La prueba solo corre contra local (recibido: ${base})`);
const sql = postgres(process.env.DATABASE_URL, { max: 2 });
const suffix = Date.now().toString(36);
let cookie = "";
let checks = 0;

function check(name, condition) { assert.ok(condition, name); checks++; console.log(`OK ${name}`); }

async function api(path, method = "GET", body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: base, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) cookie = cookies.map((c) => c.split(";")[0]).join("; ");
  return { status: response.status, data: await response.json() };
}

async function subirPdf(ownerId, folder, nombre) {
  const form = new FormData();
  form.append("file", new Blob(["%PDF-1.4\n% expediente e2e\n"], { type: "application/pdf" }), nombre);
  form.append("scope", "expediente");
  form.append("ownerId", ownerId);
  form.append("folder", folder);
  const response = await fetch(`${base}/api/expedientes/documentos`, {
    method: "POST",
    headers: { origin: base, ...(cookie ? { cookie } : {}) },
    body: form,
  });
  return { status: response.status, data: await response.json() };
}

try {
  let auth = await api("/api/auth/sign-in/email", "POST", { email: "e2e@zorro.test", password: "password-e2e-123" });
  if (auth.status !== 200) auth = await api("/api/auth/sign-up/email", "POST", { email: "e2e@zorro.test", password: "password-e2e-123", name: "Operador E2E" });
  check("login", auth.status === 200);

  let [membership] = await sql`SELECT organization_id FROM member WHERE user_id = ${auth.data.user.id} LIMIT 1`;
  if (!membership) {
    const [fixtureOrg] = await sql`SELECT id FROM organization ORDER BY created_at, id LIMIT 1`;
    if (!fixtureOrg) throw new Error("zorro_test necesita una organización de fixture");
    await sql`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${`e2e_expedientes_member_${suffix}`}, ${fixtureOrg.id}, ${auth.data.user.id}, 'owner', now())
      ON CONFLICT DO NOTHING`;
    auth = await api("/api/auth/sign-in/email", "POST", { email: "e2e@zorro.test", password: "password-e2e-123" });
    [membership] = await sql`SELECT organization_id FROM member WHERE user_id = ${auth.data.user.id} LIMIT 1`;
    check("sesión con organización asignada", auth.status === 200 && !!membership);
  }
  check("usuario E2E tiene organización", !!membership);

  const titulo = `Expediente E2E ${suffix}`;
  const creado = await api("/api/expedientes", "POST", { title: titulo });
  check("crear expediente desde el botón Nuevo", creado.status === 201);
  const id = creado.data.id;
  const listado = await api("/api/expedientes");
  check("el expediente aparece en el listado lateral", listado.data.dossiers.some((d) => d.id === id && d.title === titulo));

  const raiz = await subirPdf(id, "", "raiz.pdf");
  check("subir PDF a la raíz sin elegir destino", raiz.status === 201);
  let docs = (await api(`/api/expedientes/documentos?scope=expediente&ownerId=${id}`)).data.documents;
  check("el PDF quedó en la raíz", docs.some((d) => d.id === raiz.data.documentId && d.folder === ""));

  const carpeta = await api("/api/expedientes/carpetas", "POST", { scope: "expediente", ownerId: id, name: "Identificaciones" });
  check("crear carpeta en la raíz", carpeta.status === 201);
  const path = carpeta.data.folder.path;
  const dentro = await subirPdf(id, path, "identificacion.pdf");
  check("subir PDF dentro de la carpeta actual", dentro.status === 201);
  docs = (await api(`/api/expedientes/documentos?scope=expediente&ownerId=${id}`)).data.documents;
  check("el PDF quedó dentro de la carpeta", docs.some((d) => d.id === dentro.data.documentId && d.folder === path));

  const sub = await api("/api/expedientes/carpetas", "POST", { scope: "expediente", ownerId: id, name: "Vigentes", parentPath: path });
  const enSub = await subirPdf(id, sub.data.folder.path, "vigente.pdf");
  // «_» es comodín en LIKE: borrar «A_1» no debe tocar «AB1».
  const comodin = await api("/api/expedientes/carpetas", "POST", { scope: "expediente", ownerId: id, name: "A_1" });
  await api("/api/expedientes/carpetas", "POST", { scope: "expediente", ownerId: id, name: "AB1" });
  await api("/api/expedientes/carpetas", "POST", { scope: "expediente", ownerId: id, name: "Notas", parentPath: "AB1" });
  const enHermana = await subirPdf(id, "AB1/Notas", "hermana.pdf");
  await api(`/api/expedientes/carpetas?scope=expediente&ownerId=${id}&folderId=${comodin.data.folder.id}`, "DELETE");
  const carpetas = (await api(`/api/expedientes/carpetas?scope=expediente&ownerId=${id}`)).data.folders.map((folder) => folder.path);
  docs = (await api(`/api/expedientes/documentos?scope=expediente&ownerId=${id}`)).data.documents;
  check("borrar una carpeta no toca otra de nombre parecido", !carpetas.includes("A_1") && carpetas.includes("AB1/Notas") && docs.some((d) => d.id === enHermana.data.documentId && d.folder === "AB1/Notas"));

  const borrada = await api(`/api/expedientes/carpetas?scope=expediente&ownerId=${id}&folderId=${carpeta.data.folder.id}`, "DELETE");
  check("eliminar carpeta", borrada.status === 200);
  docs = (await api(`/api/expedientes/documentos?scope=expediente&ownerId=${id}`)).data.documents;
  check("sus documentos vuelven a la raíz", docs.some((d) => d.id === dentro.data.documentId && d.folder === ""));
  check("los de sus subcarpetas también", docs.some((d) => d.id === enSub.data.documentId && d.folder === ""));

  for (const doc of docs) {
    const res = await api(`/api/expedientes/documentos/${doc.id}`, "DELETE");
    check(`eliminar documento ${doc.name}`, res.status === 200);
  }
  const fin = await api(`/api/expedientes/${id}`, "DELETE");
  check("eliminar expediente", fin.status === 200);
  const vacio = await api("/api/expedientes");
  check("el expediente desaparece del listado", !vacio.data.dossiers.some((d) => d.id === id));

  console.log(`Expedientes E2E: ${checks} comprobaciones correctas`);
} finally {
  await sql.end();
}

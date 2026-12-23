/**
 * Datos borrados que siguen guardados, de punta a punta. Guion: tests/e2e/us-datos-rezagados.md
 *
 * Requiere la app viva contra una BD de pruebas VACÍA, y MEDIA_DIR compartido entre la
 * app y este guion. SCREENSHOT_DIR guarda capturas del panel.
 */
import { existsSync } from "node:fs";
import { mkdir, utimes, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
const MEDIA = process.env.MEDIA_DIR;
const local = new Set(["localhost", "127.0.0.1", "[::1]"]);
if (!MEDIA || ![BASE, process.env.DATABASE_URL].every((url) => local.has(new URL(url).hostname))) {
  throw new Error("e2e-data-leftovers solo puede ejecutarse contra localhost y necesita MEDIA_DIR");
}

let failures = 0;
function check(name, ok, details) {
  if (!ok) failures++;
  console.log(`${ok ? "  OK  " : "  FAIL"} ${name}${ok || details === undefined ? "" : ` — ${JSON.stringify(details)}`}`);
}

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}
);
const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });
const page = await context.newPage();
const panel = page.locator("[data-leftovers-panel]");

async function call(path, method = "GET", data) {
  const response = await context.request.fetch(`${BASE}${path}`, { method, data, headers: { origin: BASE } });
  const body = await response.text();
  let json = null;
  try { json = JSON.parse(body); } catch { /* CSV */ }
  return { status: response.status(), json, body };
}
const API = "/api/admin/data-leftovers";
const del = (category, ids) => call(API, "POST", {
  action: "delete", confirmation: "BORRAR", target: ids ? { kind: "rows", category, ids } : { kind: "files", category },
});
const group = async (key) => (await call(API)).json.groups.find((item) => item.key === key);
const rows = async (table, id) => (await sql`select count(*)::int as n from ${sql(table)} where id = ${id}`)[0].n;
async function shot(name) {
  if (process.env.SCREENSHOT_DIR) await panel.screenshot({ path: `${process.env.SCREENSHOT_DIR}/${name}.png` });
}

try {
  const signUp = await call("/api/auth/sign-up/email", "POST", { email: "e2e@zorro.test", password: "password-e2e-123", name: "E2E" });
  if (signUp.status !== 200) throw new Error(`Sin sesión: ${JSON.stringify(signUp)}`);
  await call("/api/contacts");
  const [{ id: org }] = await sql`select id from organization order by created_at limit 1`;
  const [{ id: user }] = await sql`select id from "user" limit 1`;
  const old = new Date(Date.now() - 3 * 86_400_000);
  const file = async (name) => {
    const path = join(MEDIA, org, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "contenido");
    await utimes(path, old, old);
    return path;
  };

  // — Datos —
  const contact = async (name, phone) => {
    const made = await call("/api/contacts", "POST", { name, phone });
    if (made.status >= 300) throw new Error(`No se creó el contacto: ${JSON.stringify(made)}`);
    return made.json.contact.id;
  };
  const vigente = await contact("Vera Vigente", "+5215550000001");
  const borrado = await contact("Pablo Borrado", "+5215550000002");
  const conCobro = await contact("Carla Con Cobro", "+5215550000003");
  for (const id of [borrado, conCobro]) await call(`/api/contacts/${id}`, "DELETE");
  await sql`insert into charge ${sql({ id: "chg_e2e", organization_id: org, contact_id: conCobro, concept: "Renta" })}`;
  await sql`delete from conversation where contact_id = ${borrado}`;
  await sql`insert into conversation ${sql({ id: "cv_e2e", organization_id: org, contact_id: borrado })}`;
  const adjunto = await file("ma_e2e");
  const huerfano = await file("ma_huerfano");
  for (const id of ["ma_e2e", "ma_huerfano", "ma_perdido"]) {
    await sql`insert into media_asset ${sql({ id, organization_id: org, kind: "document", mime_type: "application/pdf", storage_path: id, created_at: old })}`;
  }
  await sql`insert into message ${sql({ id: "msg_e2e", organization_id: org, conversation_id: "cv_e2e", direction: "in", text: "hola", media_asset_id: "ma_e2e" })}`;
  const pdfCliente = await file("expedientes/doc_cliente.pdf");
  const pdfSuelto = await file("expedientes/doc_suelto.pdf");
  const doc = (id, owner) => sql`insert into expediente_documento ${sql({ id, organization_id: org, scope: "cliente", owner_id: owner, folder: "General", name: `${id}.pdf`, storage_path: `expedientes/${id}.pdf`, bytes: 9 })}`;
  await doc("doc_cliente", borrado);
  await doc("doc_suelto", "ct_que_ya_no_existe");
  await file("expedientes/doc_vigente.pdf");
  await doc("doc_vigente", vigente);

  const property = (id, estado) => sql`insert into catalog_product ${sql({ id, organization_id: org, name: id, tipo: "inmueble", estado })}`;
  await property("prd_retirada", "retirado");
  await property("prd_activa", "disponible");
  const fotoRetirada = await file("catalog/retirada.jpg");
  const fotoCotizada = await file("catalog/cotizada.jpg");
  const fotoActiva = await file("catalog/activa.jpg");
  const optimizada = await file("catalog/activa.jpg.optimized.webp");
  const fotoHuerfana = await file("catalog/huerfana.jpg");
  const image = (id, product, path) => sql`insert into product_image ${sql({ id, organization_id: org, product_id: product, storage_path: path, mime_type: "image/jpeg", bytes: 9 })}`;
  await image("pi_1", "prd_retirada", "catalog/retirada.jpg");
  await image("pi_2", "prd_retirada", "catalog/cotizada.jpg");
  await image("pi_3", "prd_activa", "catalog/activa.jpg");

  const quote = (id, archived) => sql`insert into quote ${sql({ id, organization_id: org, quote_number: id, archived_at: archived })}`;
  await quote("COT-VIGENTE", null);
  await quote("COT-ARCHIVADA", old);
  await sql`insert into quote_item ${sql({ id: "qi_1", organization_id: org, quote_id: "COT-VIGENTE", product_id: "prd_retirada", name: "Casa", image_storage_path: "catalog/cotizada.jpg" })}`;
  await sql`insert into project ${sql({ id: "prj_1", organization_id: org, code: "P-1", name: "Proyecto archivado", archived_at: old })}`;
  await sql`insert into project_task ${sql([{ id: "tsk_1", organization_id: org, project_id: "prj_1", title: "Del proyecto" }, { id: "tsk_2", organization_id: org, project_id: null, title: "Suelta vigente" }])}`;

  await sql`insert into organization ${sql({ id: "org_ajena", name: "Otro negocio" })}`;
  await sql`insert into contact ${sql({ id: "ct_ajeno", organization_id: "org_ajena", wa_identity: "5215550000009", name: "Ajeno", archived_at: old })}`;

  // — Sin respaldo verificado —
  const unverified = await del("contacts", [borrado]);
  check("sin respaldo verificado no se borra nada", unverified.status === 409 && unverified.json.error.code === "verified_backup_required" && await rows("contact", borrado) === 1, unverified);
  await page.goto(`${BASE}/settings/performance`);
  await panel.getByText("todavía no borrar").waitFor();
  await panel.getByText("Pablo Borrado").waitFor();
  await panel.getByRole("checkbox", { name: /Pablo Borrado/ }).check();
  check("sin respaldo el botón está apagado", await panel.getByRole("button", { name: /Borrar 1/ }).isDisabled());
  await shot("1-sin-respaldo");

  const past = new Date(Date.now() - 3_600_000);
  await sql`insert into saas_backup_config ${sql({ id: "default", owner_user_id: user, drive_folder_id: "f", spreadsheet_id: "s", enabled: true, updated_at: new Date(Date.now() - 7_200_000) })}`;
  await sql`insert into saas_backup_run ${sql({ id: "sbr_e2e", kind: "manual", status: "restore_tested", drive_file_id: "d", verified_at: past })}`;

  // — Listado —
  const contacts = await group("contacts");
  check("lista solo lo borrado de este negocio", contacts.total === 2 && !contacts.items.some((item) => [vigente, "ct_ajeno"].includes(item.id)), contacts);
  check("explica por qué conserva lo que tiene cobros", contacts.items.find((item) => item.id === conCobro)?.blockedBy.includes("cobros"), contacts);

  for (const [name, category, ids] of [
    ["vigente", "contacts", [vigente]],
    ["con cobros", "contacts", [borrado, conCobro]],
    ["de otro negocio", "contacts", ["ct_ajeno"]],
    ["propiedad disponible", "properties", ["prd_activa"]],
    ["cotización vigente", "quotes", ["COT-VIGENTE"]],
  ]) {
    const refused = await del(category, ids);
    check(`rechaza el lote entero: ${name}`, refused.status === 409 && refused.json.error.code === "leftovers_changed", refused);
  }
  check("los rechazos no borraron nada", await rows("contact", borrado) + await rows("contact", vigente) + await rows("contact", "ct_ajeno") === 3);
  const unconfirmed = await call(API, "POST", { action: "delete", confirmation: "si", target: { kind: "rows", category: "contacts", ids: [borrado] } });
  check("exige la palabra de confirmación", unconfirmed.status === 422, unconfirmed);

  // — Borrado desde la pantalla —
  await page.reload();
  await panel.getByRole("checkbox", { name: /Pablo Borrado/ }).check();
  check("lo que está en uso no se puede marcar", await panel.getByRole("checkbox", { name: /Carla Con Cobro/ }).isDisabled());
  await panel.getByRole("button", { name: "Borrar 1…" }).click();
  await panel.getByText("Aviso 1 de 3").waitFor();
  await shot("2-aviso-1");
  await panel.getByRole("button", { name: "Continuar" }).click();
  await panel.getByText("Aviso 2 de 3").waitFor();
  await panel.getByRole("button", { name: "Continuar" }).click();
  await panel.getByText("Aviso 3 de 3").waitFor();
  check("ver los tres avisos no borra", await rows("contact", borrado) === 1);
  const confirm = panel.getByRole("button", { name: "Borrar para siempre" });
  check("el botón final espera la palabra", await confirm.isDisabled());
  await panel.getByLabel(/Escribe BORRAR/).fill("BORRAR");
  await shot("2-confirmacion");
  await confirm.click();
  await panel.getByText(/^Listo:/).waitFor();
  await shot("3-listo");
  const gone = await rows("contact", borrado) + await rows("conversation", "cv_e2e") + await rows("message", "msg_e2e") + await rows("media_asset", "ma_e2e") + await rows("expediente_documento", "doc_cliente");
  check("borra el prospecto con su chat, adjuntos y documentos", gone === 0 && !existsSync(adjunto) && !existsSync(pdfCliente), gone);
  check("conserva lo vigente", await rows("contact", vigente) + await rows("contact", conCobro) + await rows("expediente_documento", "doc_vigente") === 3);

  const href = await panel.getByRole("link", { name: "datos 1" }).getAttribute("href");
  const copy = await call(href);
  check("la copia descargable trae al prospecto", copy.status === 200 && copy.body.includes("Pablo Borrado"), copy.status);
  const [stored] = await sql`select records, records_ciphertext from data_cleanup_backup limit 1`;
  check("la copia se guarda cifrada", JSON.stringify(stored.records) === "{}" && !stored.records_ciphertext.includes("Pablo"));
  const [audit] = await sql`select metadata, target_organization_id from instance_admin_audit where action = 'data_leftovers.delete'`;
  check("queda en la bitácora", audit?.target_organization_id === org && audit.metadata.category === "contacts", audit);

  // — Resto de categorías —
  const property1 = await del("properties", ["prd_retirada"]);
  check("borra la propiedad retirada y su foto", property1.status === 200 && await rows("catalog_product", "prd_retirada") === 0 && !existsSync(fotoRetirada), property1);
  check("conserva la foto que usa una cotización", existsSync(fotoCotizada));
  const project = await del("projects", ["prj_1"]);
  check("borra el proyecto con sus tareas, no las ajenas", project.status === 200 && await rows("project", "prj_1") + await rows("project_task", "tsk_1") === 0 && await rows("project_task", "tsk_2") === 1, project);
  const quoteResult = await del("quotes", ["COT-ARCHIVADA"]);
  check("borra la cotización archivada", quoteResult.status === 200 && await rows("quote", "COT-ARCHIVADA") === 0 && await rows("quote", "COT-VIGENTE") === 1, quoteResult);
  const chat = await del("chatFiles");
  check("limpia archivos de chats borrados aunque falte uno en disco", chat.status === 200 && chat.json.total === 2 && !existsSync(huerfano), chat);
  const documents = await del("documents");
  check("limpia documentos sin dueño", documents.status === 200 && documents.json.total === 1 && !existsSync(pdfSuelto) && await rows("expediente_documento", "doc_vigente") === 1, documents);
  const photos = await del("propertyPhotos");
  check("limpia solo las fotos sin uso", photos.status === 200 && photos.json.total === 1 && !existsSync(fotoHuerfana) && [fotoActiva, optimizada, fotoCotizada].every(existsSync), photos);
  const again = await del("chatFiles");
  check("repetir sin nada pendiente no falla en silencio", again.status === 409, again);

  // — Limpiar todo, desde el menú Limpieza de Datos —
  const segundo = await contact("Quique Borrado", "+5215550000004");
  await call(`/api/contacts/${segundo}`, "DELETE");
  await property("prd_retirada_2", "retirado");
  await quote("COT-ARCHIVADA-2", old);
  const otraFoto = await file("catalog/huerfana-2.jpg");
  await page.goto(`${BASE}/settings/data-cleanup`);
  await panel.getByRole("button", { name: "Limpiar todo" }).click();
  await panel.getByText("de todas las secciones").waitFor();
  await panel.getByRole("button", { name: "Cancelar" }).click();
  check("cancelar en el primer aviso no borra", await rows("contact", segundo) === 1);
  await panel.getByRole("button", { name: "Limpiar todo" }).click();
  await panel.getByRole("button", { name: "Continuar" }).click();
  await panel.getByRole("button", { name: "Continuar" }).click();
  await panel.getByLabel(/Escribe BORRAR/).fill("BORRAR");
  await panel.getByRole("button", { name: "Borrar para siempre" }).click();
  await panel.getByText(/^Listo:/).waitFor();
  await shot("5-limpiar-todo");
  check("limpiar todo vacía cada sección", await rows("contact", segundo) + await rows("catalog_product", "prd_retirada_2") + await rows("quote", "COT-ARCHIVADA-2") === 0 && !existsSync(otraFoto));
  check("limpiar todo respeta lo vigente y lo que está en uso", await rows("contact", vigente) + await rows("contact", conCobro) + await rows("catalog_product", "prd_activa") + await rows("quote", "COT-VIGENTE") + await rows("contact", "ct_ajeno") === 5 && existsSync(fotoActiva));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await panel.getByText("Carla Con Cobro").waitFor();
  await shot("4-movil");

  await sql`update member set role = 'admin' where user_id = ${user}`;
  const forbidden = await call(API);
  check("quien no es propietario no entra", forbidden.status === 403, forbidden);
} catch (error) {
  failures++;
  console.error(error);
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/fallo.png` });
} finally {
  await browser.close();
  await sql.end();
}
console.log(failures ? `\n${failures} comprobación(es) fallaron` : "\nTodo en verde");
process.exit(failures ? 1 : 0);

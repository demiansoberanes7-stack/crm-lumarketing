/**
 * Archivos de punta a punta contra la app real: lo que se sube se descarga con
 * los mismos bytes, las vistas son ligeras y nada cruza entre negocios.
 * Necesita DATABASE_URL local y MEDIA_DIR, los mismos de la app.
 */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import sharp from "sharp";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname) || !/@(localhost|127\.0\.0\.1):/.test(process.env.DATABASE_URL ?? "")) throw new Error("Solo corre contra una app y una base locales");
const MEDIA = process.env.MEDIA_DIR;
const sql = postgres(process.env.DATABASE_URL, { max: 2 });
const run = Date.now().toString(36);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log(`${ok ? "OK  " : "MAL "} ${name}${ok || detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`); };
const WEBP = { accept: "image/avif,image/webp,*/*" };

async function person(name) {
  let cookie = "";
  const call = async (path, init = {}) => {
    const response = await fetch(BASE + path, { ...init, headers: { origin: BASE, cookie, ...init.headers } });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) cookie = cookies.map((item) => item.split(";")[0]).join("; ");
    return response;
  };
  const json = async (path, method, body) => { const response = await call(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: response.status, data: await response.json().catch(() => null) }; };
  const up = await json("/api/auth/sign-up/email", "POST", { email: `${name}-${run}@archivos.test`, password: "archivos-e2e-123", name });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  // Quien ya hay en la base decide si el alta crea su negocio sola o en el segundo paso.
  let [member] = await sql`select organization_id from member where user_id = ${up.data.user.id}`;
  if (!member) {
    const id = `org_${name}_${run}`;
    await sql`insert into organization (id, name, slug, created_at) values (${id}, ${name}, ${`${name}-${run}`}, now())`;
    await sql`insert into member (id, organization_id, user_id, role, created_at) values (${`mem_${name}_${run}`}, ${id}, ${up.data.user.id}, 'owner', now())`;
    member = { organization_id: id };
  }
  return { call, json, id: up.data.user.id, org: member.organization_id };
}
const bytesOf = async (response) => Buffer.from(await response.arrayBuffer());
const upload = (who, path, fields) => { const form = new FormData(); for (const [key, value] of Object.entries(fields)) Array.isArray(value) ? form.append(key, new Blob([value[0]], { type: value[2] }), value[1]) : form.append(key, value); return who.call(path, { method: "POST", body: form }); };

try {
  const ana = await person("ana");
  const beto = await person("beto");

  console.log("Fotos del inventario");
  const camera = await sharp(randomBytes(4000 * 3000 * 3), { raw: { width: 4000, height: 3000, channels: 3 } }).blur(3).jpeg({ quality: 92 }).withMetadata({ orientation: 6 }).toBuffer();
  const ficha = await sharp(camera).rotate().resize(1080, 1350, { fit: "cover" }).jpeg().toBuffer();
  const product = await ana.json("/api/catalog", "POST", { name: `Casa ${run}`, price: 100000 });
  const productId = product.data?.product?.id ?? product.data?.id;
  assert.ok(productId, JSON.stringify(product));
  const sent = await upload(ana, `/api/catalog/${productId}/images`, { file: [camera, "IMG_0001.jpg", "image/jpeg"], ficha: [ficha, "ficha.jpg", "image/jpeg"] });
  const { image } = await sent.json();
  check(`sube la foto original completa (${(camera.length / 1048576).toFixed(1)} MB, 12 MP)`, sent.status === 201, sent.status);
  check("guarda sus medidas como se ve, derecha", image.width === 3000 && image.height === 4000, [image.width, image.height]);
  const original = await bytesOf(await fetch(`${BASE}${image.url}?download=1`, { headers: WEBP }));
  check("descargar da los mismos bytes (SHA-256) y la misma resolución", sha(original) === sha(camera) && (await sharp(original).metadata()).width === 4000);
  const thumb = await bytesOf(await fetch(`${BASE}${image.url}?v=thumb`, { headers: WEBP }));
  const preview = await bytesOf(await fetch(`${BASE}${image.url}?v=preview`, { headers: WEBP }));
  const seen = await sharp(thumb).metadata();
  check(`la miniatura pesa ${(thumb.length / 1024).toFixed(0)} KB y la vista ${(preview.length / 1024).toFixed(0)} KB`, thumb.length < camera.length / 20 && preview.length < camera.length / 3 && seen.width === 270 && seen.height === 360, [thumb.length, preview.length, seen.width, seen.height]);
  const pdf = await ana.call(`/api/catalog/${productId}/ficha`);
  check("la ficha en PDF sigue saliendo", pdf.status === 200 && (await bytesOf(pdf)).subarray(0, 5).toString() === "%PDF-", pdf.status);

  console.log("Documentos");
  const dossier = (await ana.json("/api/expedientes", "POST", { title: `Expediente ${run}` })).data.id;
  const documentBytes = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(9 * 1024 * 1024)]);
  const send = (name) => upload(ana, "/api/expedientes/documentos", { file: [documentBytes, name, "application/pdf"], scope: "expediente", ownerId: dossier, folder: "" });
  const ids = (await Promise.all([1, 2, 3, 4].map(async (n) => (await send(`Escritura Peña ${n}.pdf`)).json()))).map((item) => item.documentId);
  check("cuatro cargas de 9 MB a la vez", ids.every(Boolean), ids);
  const got = await ana.call(`/api/expedientes/documentos/${ids[0]}?download=1`);
  check("descarga idéntica y con su nombre, acentos incluidos", sha(await bytesOf(got)) === sha(documentBytes) && decodeURIComponent(got.headers.get("content-disposition")).includes("attachment") && decodeURIComponent(got.headers.get("content-disposition")).includes("Escritura Peña 1.pdf"), got.headers.get("content-disposition"));
  const many = await Promise.all(Array.from({ length: 12 }, async (_, n) => sha(await bytesOf(await ana.call(`/api/expedientes/documentos/${ids[n % 4]}`)))));
  check("doce descargas a la vez, todas iguales al original", many.every((hash) => hash === sha(documentBytes)));
  check("un archivo que no es PDF se rechaza por su contenido", (await upload(ana, "/api/expedientes/documentos", { file: [Buffer.from("<html>"), "falso.pdf", "application/pdf"], scope: "expediente", ownerId: dossier, folder: "" })).status === 415);
  check("uno de más de 10 MB se rechaza", (await upload(ana, "/api/expedientes/documentos", { file: [Buffer.concat([documentBytes, documentBytes]), "grande.pdf", "application/pdf"], scope: "expediente", ownerId: dossier, folder: "" })).status === 413);

  console.log("Adjuntos del chat");
  const asset = `med_${run}`;
  writeFileSync(join(MEDIA, ana.org, asset), camera);
  await sql`insert into media_asset (id, organization_id, kind, mime_type, file_name, file_size, storage_path, fetch_status) values (${asset}, ${ana.org}, 'image', 'image/jpeg', 'Fachada año.jpg', ${camera.length}, ${`${ana.org}/${asset}`}, 'available')`;
  const view = await ana.call(`/api/media/${asset}?v=preview`, { headers: WEBP });
  check("en el chat se ve la versión ligera", view.headers.get("content-type") === "image/webp" && (await bytesOf(view)).length < camera.length / 3);
  const down = await ana.call(`/api/media/${asset}?download=1`, { headers: WEBP });
  check("«Descargar original» entrega el JPEG original", down.headers.get("content-type") === "image/jpeg" && sha(await bytesOf(down)) === sha(camera));

  console.log("Entre negocios");
  const doors = [`/api/media/${asset}`, `/api/media/${asset}?download=1`, `/api/media/${asset}?v=thumb`, `/api/expedientes/documentos/${ids[0]}?download=1`];
  check("otro negocio recibe 404 en todo", (await Promise.all(doors.map(async (path) => (await beto.call(path)).status))).every((status) => status === 404));
  check("sin sesión no se abre nada privado", (await Promise.all(doors.map(async (path) => (await fetch(BASE + path)).status))).every((status) => status === 401));
  const sneaky = [`${ana.org}/${asset}`, `${ana.org}/derived/preview/${asset}.webp`, `${ana.org}/expedientes/${ids[0]}.pdf`, `${ana.org}/..%2f${ana.org}%2f${asset}`];
  check("la ruta pública no entrega privados ni sus versiones", (await Promise.all(sneaky.map(async (path) => (await fetch(`${BASE}/api/media/public/${path}`)).status))).every((status) => [404, 422].includes(status)));

  console.log("Registro, copias y limpieza");
  // Beto sube el MISMO archivo: la huella coincide, pero no se comparte nada.
  const other = (await beto.json("/api/expedientes", "POST", { title: "Otro" })).data.id;
  const foreign = (await (await upload(beto, "/api/expedientes/documentos", { file: [documentBytes, "igual.pdf", "application/pdf"], scope: "expediente", ownerId: other, folder: "" })).json()).documentId;
  const [operator] = await sql`select u.id, u.email from "user" u join member m on m.user_id = u.id order by u.created_at, u.id limit 1`;
  const boss = operator.id === ana.id ? ana : null;
  const forbidden = await beto.call("/api/admin/storage");
  check("el panel de almacenamiento es solo de quien opera la instancia", forbidden.status === 403, forbidden.status);
  if (!boss) console.log("     (la base ya tenía dueño: panel y unión se prueban solo en una base limpia)");
  else {
    const path = (id, org = ana.org) => join(MEDIA, org, "expedientes", `${id}.pdf`);
    const orphan = join(MEDIA, ana.org, `med_huerfano_${run}`);
    writeFileSync(orphan, "sin registro");
    await import("node:fs/promises").then(({ utimes }) => utimes(orphan, new Date(0), new Date(0)));
    // Como en instalaciones antiguas: la clave de quien ya se borró sigue escrita.
    await sql`do $$ declare r record; begin for r in select conname from pg_constraint where conrelid = 'expediente_documento'::regclass and contype = 'f' and confrelid = '"user"'::regclass loop execute format('alter table expediente_documento drop constraint %I', r.conname); end loop; end $$`;
    await sql`update expediente_documento set uploaded_by = 'persona-borrada' where id = ${ids[3]}`;
    const scan = await boss.json("/api/admin/storage", "POST", { action: "revisar" });
    const mine = scan.data.report.organizations.find((row) => row.id === ana.org);
    check("cuenta 3 copias de sobra en el negocio de Ana", mine.duplicates >= 3, mine);
    check("señala el archivo que nadie usa, sin borrarlo", mine.orphans === 1 && existsSync(orphan), mine);
    const [row] = await sql`select * from stored_file where organization_id = ${ana.org} and storage_path = ${`expedientes/${ids[0]}.pdf`}`;
    check("registra huella, tamaño, dueño y tipo", row.sha256 === sha(documentBytes) && Number(row.bytes) === documentBytes.length && row.owner_id === ana.id && row.mime_type === "application/pdf", row);
    const [orphaned] = await sql`select owner_id, sha256 from stored_file where organization_id = ${ana.org} and storage_path = ${`expedientes/${ids[3]}.pdf`}`;
    check("si quien lo subió ya no existe, se registra sin dueño", orphaned?.owner_id === null && orphaned.sha256 === sha(documentBytes), orphaned);
    const join1 = await boss.json("/api/admin/storage", "POST", { action: "unir" });
    check(`unir libera ${(join1.data.bytes / 1048576).toFixed(0)} MB`, join1.data.shared >= 3 && new Set(ids.map((id) => statSync(path(id)).ino)).size === 1, join1.data);
    check("el archivo igual de otro negocio sigue aparte", statSync(path(foreign, beto.org)).ino !== statSync(path(ids[0])).ino);
    await ana.call(`/api/expedientes/documentos/${ids[0]}`, { method: "DELETE" });
    check("borrar una copia no toca las demás", !existsSync(path(ids[0])) && sha(await bytesOf(await ana.call(`/api/expedientes/documentos/${ids[1]}?download=1`))) === sha(documentBytes));
    rmSync(join(MEDIA, ana.org, asset));
    const stale = join(MEDIA, ana.org, "derived", "preview", `${asset}.webp`);
    await import("node:fs/promises").then(({ utimes }) => utimes(stale, new Date(0), new Date(0)));
    await boss.json("/api/admin/storage", "POST", { action: "revisar" });
    check("la versión ligera se va cuando su original ya no existe", !existsSync(stale));
    const [{ requests }] = await sql`select coalesce(sum(requests), 0)::int as requests from file_transfer_daily where organization_id = ${ana.org} and kind = 'original'`;
    check("las descargas quedan contadas", requests >= 14, requests);
  }
  check("no quedan archivos a medias", !readdirSync(join(MEDIA, ana.org), { recursive: true }).some((name) => String(name).endsWith(".tmp")));
} finally {
  await sql.end();
}
console.log(failed ? `\n${failed} comprobaciones fallaron` : "\nTodo bien");
process.exit(failed ? 1 : 0);

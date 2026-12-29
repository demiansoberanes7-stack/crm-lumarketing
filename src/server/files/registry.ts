import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { link, readdir, rename, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import sharp from "sharp";
import { getDb, schema as s } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { mediaRootDir, resolveMediaFile, withinOrganization } from "@/server/media-path";
import { DERIVED_DIR, VARIANTS } from "@/server/files/variants";

/**
 * Registro de archivos: recorre `MEDIA_DIR` y anota tamaño, huella, medidas y
 * si alguien lo sigue usando. Así cubre todas las cargas —las de hoy y las
 * anteriores— sin que cada módulo tenga que avisar.
 *
 * Es solo informe: lo único que borra son versiones ligeras cuyo original ya no
 * existe. Ningún original se elimina aquí.
 */
const SIDECAR = ".optimized.webp";
const FIRST_RUN_MS = 3 * 60_000;
const INTERVAL_MS = 6 * 60 * 60_000;
const BATCH = 200;
/** Un archivo recién escrito puede estar a medio guardar, o su fila aún sin confirmar. */
const SETTLE_MS = 5 * 60_000;

/** Categorías donde se sabe qué tabla usa cada archivo. En las demás no se afirma que sobre. */
const VERIFIED = new Set(["chat", "catalogo", "expedientes", "notas", "asesores"]);
/** Donde cada archivo tiene nombre propio y nunca se reescribe en su lugar. */
const SHAREABLE = ["chat", "catalogo", "expedientes", "notas"];

export function fileCategory(storagePath: string): string {
  const [first, ...rest] = storagePath.split("/");
  if (rest.length === 0) return first!.startsWith("logo-") || first === "favicon" ? "marca" : "chat";
  return ({ catalog: "catalogo", expedientes: "expedientes", contacts: "notas", advisor: "asesores", social: "publicaciones", copilot: "conocimiento", contratos: "contratos", seguridad: "sistema" } as Record<string, string>)[first!] ?? "otros";
}

type Found = { path: string; absolute: string; bytes: number; mtime: Date; inode: string; derivedBytes: number };

async function walk(root: string, relative = ""): Promise<{ path: string; absolute: string; bytes: number; mtime: Date; inode: string }[]> {
  const entries = await readdir(join(root, relative), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const out: Awaited<ReturnType<typeof walk>> = [];
  for (const entry of entries) {
    const path = relative ? `${relative}/${entry.name}` : entry.name;
    // Los enlaces simbólicos no se siguen: podrían salir de la carpeta del negocio.
    if (entry.isDirectory()) out.push(...await walk(root, path));
    else if (entry.isFile()) {
      const info = await stat(join(root, path)).catch(() => null);
      if (info) out.push({ path, absolute: join(root, path), bytes: info.size, mtime: info.mtime, inode: `${info.dev}:${info.ino}` });
    }
  }
  return out;
}

const isTemporary = (path: string) => /(\.tmp|\.part)$/.test(path) || /(^|\/)tmp-[0-9a-f]+$/.test(path);

/** Originales con el peso de sus versiones, y las versiones que se quedaron sin original. */
async function inspect(organizationId: string): Promise<{ originals: Found[]; strays: string[] }> {
  const root = resolve(mediaRootDir(), organizationId);
  const all = (await walk(root)).filter((file) => !isTemporary(file.path));
  const originals = new Map<string, Found>();
  const derived: { of: string; file: (typeof all)[number] }[] = [];
  for (const file of all) {
    const variant = Object.keys(VARIANTS).map((name) => `${DERIVED_DIR}/${name}/`).find((prefix) => file.path.startsWith(prefix));
    if (variant) derived.push({ of: file.path.slice(variant.length).replace(/\.(webp|jpg)$/, ""), file });
    else if (file.path.endsWith(SIDECAR)) derived.push({ of: file.path.slice(0, -SIDECAR.length), file });
    else originals.set(file.path, { ...file, derivedBytes: 0 });
  }
  const strays: string[] = [];
  for (const { of, file } of derived) {
    const original = originals.get(of);
    if (original) original.derivedBytes += file.bytes;
    else if (file.mtime.getTime() < Date.now() - SETTLE_MS) strays.push(file.absolute);
  }
  return { originals: [...originals.values()], strays };
}

export async function fileSha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

type Use = { ownerId: string | null; mimeType: string | null };

/** Quién usa cada archivo, según las tablas de cada módulo. */
async function usedPaths(organizationId: string): Promise<Map<string, Use>> {
  const db = getDb();
  const own = <T extends { organizationId: Parameters<typeof scoped>[0] }>(table: T, extra?: Parameters<typeof scoped>[2]) => scoped(table.organizationId, organizationId, extra);
  const [people, chat, images, quoted, documents, notes, portals] = await Promise.all([
    db.select({ id: s.user.id }).from(s.user),
    db.select({ path: s.mediaAsset.storagePath, id: s.mediaAsset.id, mimeType: s.mediaAsset.mimeType }).from(s.mediaAsset).where(own(s.mediaAsset, isNotNull(s.mediaAsset.storagePath))),
    db.select({ path: s.productImage.storagePath, ficha: s.productImage.fichaStoragePath, ownerId: s.productImage.uploadedBy, mimeType: s.productImage.mimeType }).from(s.productImage).where(own(s.productImage)),
    db.selectDistinct({ path: s.quoteItem.imageStoragePath }).from(s.quoteItem).where(own(s.quoteItem, isNotNull(s.quoteItem.imageStoragePath))),
    db.select({ path: s.expedienteDocumento.storagePath, ownerId: s.expedienteDocumento.uploadedBy, mimeType: s.expedienteDocumento.mimeType }).from(s.expedienteDocumento).where(own(s.expedienteDocumento)),
    db.select({ path: s.contactNoteAttachment.storagePath, ownerId: s.contactNoteAttachment.uploadedBy, mimeType: s.contactNoteAttachment.mimeType }).from(s.contactNoteAttachment).where(own(s.contactNoteAttachment)),
    db.select({ photo: s.advisorPortal.photoPath, logo: s.advisorPortal.logoPath, ownerId: s.advisorPortal.userId }).from(s.advisorPortal).where(own(s.advisorPortal)),
  ]);
  const used = new Map<string, Use>();
  const add = (path: string | null, use: Partial<Use>) => { if (path) used.set(withinOrganization(organizationId, path), { ownerId: null, mimeType: null, ...use }); };
  for (const { path } of quoted) add(path, {});
  for (const row of chat) { add(row.path, { mimeType: row.mimeType }); add(row.id, { mimeType: row.mimeType }); }
  for (const row of images) { add(row.ficha, { ownerId: row.ownerId, mimeType: "image/jpeg" }); add(row.path, row); }
  for (const row of [...documents, ...notes]) add(row.path, row);
  for (const row of portals) { add(row.photo, row); add(row.logo, row); }
  // Quien subió el archivo pudo borrarse después, y hay tablas antiguas que
  // conservan su clave. El archivo se registra igual, sin dueño.
  const present = new Set(people.map((person) => person.id));
  for (const use of used.values()) if (use.ownerId && !present.has(use.ownerId)) use.ownerId = null;
  return used;
}

const BY_EXTENSION: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", pdf: "application/pdf", mp4: "video/mp4", mov: "video/quicktime" };

async function dimensions(path: string, mime: string | null): Promise<{ width: number | null; height: number | null }> {
  if (!mime?.startsWith("image/")) return { width: null, height: null };
  // Solo lee el encabezado de la imagen.
  const info = await sharp(path).metadata().catch(() => null);
  return { width: info?.autoOrient?.width ?? info?.width ?? null, height: info?.autoOrient?.height ?? info?.height ?? null };
}

/** Pone al día el registro de un negocio. Solo lee completo lo nuevo o lo que cambió. */
export async function indexOrganizationFiles(organizationId: string): Promise<{ files: number; hashed: number; strays: number }> {
  const db = getDb();
  const F = s.storedFile;
  const startedAt = Date.now();
  const [{ originals, strays }, used, known] = await Promise.all([
    inspect(organizationId),
    usedPaths(organizationId),
    db.select().from(F).where(scoped(F.organizationId, organizationId)),
  ]);
  const before = new Map(known.map((row) => [row.storagePath, row]));
  const changed: (typeof F.$inferInsert)[] = [];
  let hashed = 0;
  for (const file of originals) {
    const row = before.get(file.path);
    before.delete(file.path);
    const category = fileCategory(file.path);
    const use = used.get(file.path);
    const referenced = Boolean(use) || !VERIFIED.has(category) || file.mtime.getTime() > startedAt - SETTLE_MS;
    const same = row && row.sha256 && row.bytes === file.bytes && (row.inode === file.inode || row.modifiedAt.getTime() === file.mtime.getTime());
    if (same && row.referenced === referenced && row.derivedBytes === file.derivedBytes && row.inode === file.inode && row.ownerId === (use?.ownerId ?? null)) continue;
    const mimeType = use?.mimeType?.split(";")[0]?.slice(0, 255) ?? BY_EXTENSION[file.path.split(".").pop()!.toLowerCase()] ?? null;
    const base = { organizationId, storagePath: file.path, category, mimeType, bytes: file.bytes, derivedBytes: file.derivedBytes, ownerId: use?.ownerId ?? null, referenced, inode: file.inode, modifiedAt: file.mtime, uploadedAt: row?.uploadedAt ?? file.mtime, indexedAt: new Date() };
    if (same) changed.push({ ...base, sha256: row.sha256, width: row.width, height: row.height, status: "listo" });
    else {
      // De uno en uno: la huella de un archivo grande no debe competir con las pantallas.
      const sha256 = await fileSha256(file.absolute).catch(() => null);
      hashed += 1;
      changed.push({ ...base, sha256, ...await dimensions(file.absolute, mimeType), status: sha256 ? "listo" : "error" });
    }
  }
  for (let at = 0; at < changed.length; at += BATCH) {
    await db.insert(F).values(changed.slice(at, at + BATCH)).onConflictDoUpdate({
      target: [F.organizationId, F.storagePath],
      set: Object.fromEntries((["category", "sha256", "mimeType", "bytes", "derivedBytes", "width", "height", "ownerId", "referenced", "status", "inode", "modifiedAt", "indexedAt"] as const).map((key) => [key, sql.raw(`excluded."${F[key].name}"`)])),
    });
  }
  const gone = [...before.keys()];
  for (let at = 0; at < gone.length; at += BATCH) await db.delete(F).where(scoped(F.organizationId, organizationId, inArray(F.storagePath, gone.slice(at, at + BATCH))));
  for (const path of strays) await rm(path, { force: true }).catch(() => undefined);
  return { files: originals.length, hashed, strays: strays.length };
}

/**
 * Dos copias idénticas DEL MISMO NEGOCIO pasan a ocupar el espacio de una: cada
 * registro conserva su ruta, y borrar uno no afecta al otro (enlace duro). Se
 * comparan los bytes otra vez antes de unirlas. Entre negocios no se comparte nada.
 */
export async function shareDuplicates(organizationId: string): Promise<{ shared: number; bytes: number }> {
  const F = s.storedFile;
  const rows = await getDb().select().from(F).where(scoped(F.organizationId, organizationId, and(eq(F.status, "listo"), isNotNull(F.sha256), inArray(F.category, SHAREABLE))));
  const groups = new Map<string, string[]>();
  for (const row of rows) groups.set(row.sha256!, [...groups.get(row.sha256!) ?? [], row.storagePath]);
  let shared = 0;
  let bytes = 0;
  for (const [sha256, paths] of groups) {
    if (paths.length < 2) continue;
    const [keep, ...copies] = paths.sort().map((path) => resolveMediaFile(organizationId, ...path.split("/")));
    if (!keep || await fileSha256(keep).catch(() => null) !== sha256) continue;
    for (const copy of copies) {
      if (!copy) continue;
      const [a, b] = await Promise.all([stat(keep).catch(() => null), stat(copy).catch(() => null)]);
      if (!a || !b || a.size === 0 || (a.ino === b.ino && a.dev === b.dev) || await fileSha256(copy).catch(() => null) !== sha256) continue;
      const temporary = `${copy}.${randomUUID()}.tmp`;
      try {
        await link(keep, temporary);
        await rename(temporary, copy);
        shared += 1;
        bytes += b.size;
      } catch {
        // El disco del hosting puede no admitirlo: las dos copias siguen como estaban.
      } finally {
        await rm(temporary, { force: true }).catch(() => undefined);
      }
    }
  }
  if (shared) await indexOrganizationFiles(organizationId);
  return { shared, bytes };
}

const state = globalThis as typeof globalThis & { __fileIndex?: ReturnType<typeof setInterval>; __fileIndexRun?: Promise<void> };

/** Una vuelta a la vez, venga del reloj o del botón. */
export function indexAllFiles(): Promise<void> {
  return (state.__fileIndexRun ??= (async () => {
    const organizations = await getDb().select({ id: s.organization.id }).from(s.organization);
    for (const { id } of organizations) await indexOrganizationFiles(id).catch((error) => console.error("[archivos] no se pudo revisar un negocio:", error instanceof Error ? error.message : error));
  })().finally(() => { state.__fileIndexRun = undefined; }));
}

export async function startFileIndex(): Promise<void> {
  if (state.__fileIndex) return;
  const run = () => void indexAllFiles().catch((error) => console.error("[archivos] falló la revisión:", error instanceof Error ? error.message : error));
  setTimeout(run, FIRST_RUN_MS).unref?.();
  state.__fileIndex = setInterval(run, INTERVAL_MS);
  state.__fileIndex.unref?.();
}

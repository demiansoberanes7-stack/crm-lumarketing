import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { isSocialFile, isSocialPhoto, type SocialKind } from "@/lib/social-posts";
import { mediaRootDir, resolveMediaFile } from "@/server/media-path";

/**
 * Copias en JPEG de lo que se publica. Meta descarga cada foto por su dirección,
 * así que son públicas con nombre al azar; Instagram solo admite JPEG entre 4:5
 * y 1.91:1. Son copias: cambiar la ficha no altera lo ya programado.
 */
export const SOCIAL_DIR = "social";
const MIN_RATIO = 4 / 5;
const MAX_RATIO = 1.91;
const MAX_WIDTH = 1440;

export const socialPhotoUrl = (organizationId: string, file: string) => `/api/media/public/${organizationId}/${SOCIAL_DIR}/${file}`;

/** Recorta apenas lo que se pasa de la proporción; lo muy alargado se completa con blanco para no cortar la casa. */
export async function toSocialJpeg(bytes: Uint8Array): Promise<Buffer> {
  const { data, info } = await sharp(bytes, { limitInputPixels: 60_000_000 }).rotate().flatten({ background: "#ffffff" })
    .toColourspace("srgb").resize({ width: 2160, height: 2160, fit: "inside", withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  const ratio = info.width / info.height;
  const target = Math.min(MAX_RATIO - 0.005, Math.max(MIN_RATIO, ratio));
  const crop = ratio >= 0.7 && ratio <= 2.15;
  const natural = (target > ratio) === crop ? info.width : Math.round(info.height * target);
  const width = Math.min(MAX_WIDTH, Math.max(320, natural));
  return sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
    .resize({ width, height: Math.round(width / target), fit: crop ? "cover" : "contain", background: "#ffffff" })
    .jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

/** Historia: ocupa toda la pantalla (9:16) sin cortar la foto; lo que sobra es ella misma, difuminada. */
export async function toStoryJpeg(bytes: Uint8Array): Promise<Buffer> {
  const size = { width: 1080, height: 1920 };
  const base = await sharp(bytes, { limitInputPixels: 60_000_000 }).rotate().flatten({ background: "#ffffff" }).toColourspace("srgb")
    .resize({ width: 2160, height: 2160, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 1 }).toBuffer();
  const photo = await sharp(base).resize({ ...size, fit: "inside" }).toBuffer();
  return sharp(base).resize({ ...size, fit: "cover" }).blur(40).modulate({ brightness: 0.8 })
    .composite([{ input: photo, gravity: "centre" }]).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

/** `null` = el archivo no es una foto que se pueda leer. */
export async function storeSocialPhoto(organizationId: string, bytes: Uint8Array, kind: SocialKind = "post"): Promise<string | null> {
  const jpeg = await (kind === "story" ? toStoryJpeg : toSocialJpeg)(bytes).catch(() => null);
  if (!jpeg) return null;
  const file = `${newId("socialPhoto")}.jpg`;
  const path = resolveMediaFile(organizationId, SOCIAL_DIR, file)!;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, jpeg, { flag: "wx" });
  return file;
}

export function socialPhotoExists(organizationId: string, file: string): boolean {
  const path = isSocialFile(file) ? resolveMediaFile(organizationId, SOCIAL_DIR, file) : null;
  return path !== null && existsSync(path);
}

/** Copia fotos de la ficha, en el orden pedido. `null` en la que ya no está. */
export async function copyProductPhotos(organizationId: string, productId: string, imageIds: string[], kind: SocialKind = "post"): Promise<Map<string, string | null>> {
  if (imageIds.length === 0) return new Map();
  const image = schema.productImage;
  const rows = await getDb().select({ id: image.id, path: image.storagePath }).from(image)
    .where(scoped(image.organizationId, organizationId, eq(image.productId, productId), inArray(image.id, imageIds)));
  const copies = new Map<string, string | null>(imageIds.map((id) => [id, null]));
  for (const row of rows) {
    const path = resolveMediaFile(organizationId, ...row.path.split("/"));
    const bytes = path ? await readFile(path).catch(() => null) : null;
    copies.set(row.id, bytes ? await storeSocialPhoto(organizationId, bytes, kind) : null);
  }
  return copies;
}

/** Copia propia para otra publicación: borrar una nunca deja a la otra sin fotos. */
export async function duplicateSocialPhotos(organizationId: string, files: string[]): Promise<string[]> {
  const copies: string[] = [];
  for (const file of files) {
    const from = isSocialPhoto(file) ? resolveMediaFile(organizationId, SOCIAL_DIR, file) : null;
    const bytes = from ? await readFile(from).catch(() => null) : null;
    if (!bytes) continue;
    const copy = `${newId("socialPhoto")}.jpg`;
    await writeFile(resolveMediaFile(organizationId, SOCIAL_DIR, copy)!, bytes, { flag: "wx" });
    copies.push(copy);
  }
  return copies;
}

export async function removeSocialPhotos(organizationId: string, files: string[]): Promise<void> {
  await Promise.all(files.filter(isSocialFile).map(async (file) => {
    const path = resolveMediaFile(organizationId, SOCIAL_DIR, file);
    if (path) await rm(path, { force: true }).catch(() => undefined);
  }));
}

const ORPHAN_MS = 24 * 60 * 60_000;

/** Fotos que se subieron y nunca se guardaron en una publicación. */
export async function removeOrphanPhotos(now = Date.now()): Promise<number> {
  const post = schema.socialPost;
  let removed = 0;
  for (const organizationId of await readdir(mediaRootDir()).catch(() => [] as string[])) {
    const dir = resolveMediaFile(organizationId, SOCIAL_DIR);
    const files = dir ? (await readdir(dir).catch(() => [] as string[])).filter((file) => isSocialFile(file) || /^spv_.*\.part(\.2)?$/.test(file)) : [];
    if (files.length === 0) continue;
    const rows = await getDb().select({ photos: post.photos, video: post.video }).from(post).where(scoped(post.organizationId, organizationId));
    const used = new Set(rows.flatMap((row) => (row.video ? [...row.photos, row.video] : row.photos)));
    for (const file of files) {
      if (used.has(file)) continue;
      const age = now - ((await stat(resolveMediaFile(organizationId, SOCIAL_DIR, file)!).catch(() => null))?.mtimeMs ?? now);
      if (age < ORPHAN_MS) continue;
      await rm(resolveMediaFile(organizationId, SOCIAL_DIR, file)!, { force: true }).catch(() => undefined);
      removed += 1;
    }
  }
  return removed;
}

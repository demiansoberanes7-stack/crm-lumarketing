import { mkdir, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { desc, eq } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { FREE_FLYER_DEFAULT, photoShapeFor, type FreeFlyer, type SavedFreeFlyer } from "@/lib/flyer/free";
import { advisorId } from "@/server/auth/advisor-scope";
import { resolveMediaFile } from "@/server/media-path";

const PHOTO_DIR = "flyers";
const PHOTO_MAX_SIDE = 2000;
const ORPHAN_AGE_MS = 86_400_000;

/** Cada asesor ve sus volantes; administración, todos. */
function visible(session: SessionContext, id?: string) {
  const owner = advisorId(session);
  return scoped(schema.freeFlyer.organizationId, session.organizationId,
    id ? eq(schema.freeFlyer.id, id) : undefined, owner ? eq(schema.freeFlyer.createdBy, owner) : undefined);
}

const toDto = (row: typeof schema.freeFlyer.$inferSelect): SavedFreeFlyer => ({
  id: row.id, name: row.name, designs: row.designs.map((design) => ({ ...FREE_FLYER_DEFAULT, ...design })), updatedAt: row.updatedAt.toISOString(),
});

export async function listFreeFlyers(session: SessionContext): Promise<SavedFreeFlyer[]> {
  const rows = await getDb().select().from(schema.freeFlyer).where(visible(session)).orderBy(desc(schema.freeFlyer.updatedAt)).limit(200);
  return rows.map(toDto);
}

export async function createFreeFlyer(session: SessionContext, input: { name: string; designs: FreeFlyer[] }): Promise<SavedFreeFlyer> {
  const [row] = await getDb().insert(schema.freeFlyer)
    .values({ id: newId("freeFlyer"), organizationId: session.organizationId, createdBy: session.userId, ...input }).returning();
  return toDto(row!);
}

export async function updateFreeFlyer(session: SessionContext, id: string, input: { name: string; designs: FreeFlyer[] }): Promise<SavedFreeFlyer | null> {
  const [row] = await getDb().update(schema.freeFlyer).set({ ...input, updatedAt: new Date() }).where(visible(session, id)).returning();
  await removeOrphanPhotos(session.organizationId);
  return row ? toDto(row) : null;
}

export async function deleteFreeFlyer(session: SessionContext, id: string): Promise<boolean> {
  const rows = await getDb().delete(schema.freeFlyer).where(visible(session, id)).returning({ id: schema.freeFlyer.id });
  await removeOrphanPhotos(session.organizationId);
  return rows.length > 0;
}

export function freeFlyerPhotoPath(organizationId: string, photoId: string): string | null {
  return resolveMediaFile(organizationId, PHOTO_DIR, `${photoId}.jpg`);
}

/** Guarda la foto ya girada, reducida y en JPEG. `null` si el archivo no es una imagen legible. */
export async function saveFreeFlyerPhoto(organizationId: string, bytes: Uint8Array): Promise<{ id: string; shape: FreeFlyer["photoShape"] } | null> {
  const { default: sharp } = await import("sharp");
  const photo = await sharp(bytes, { limitInputPixels: 60_000_000 }).rotate()
    .resize(PHOTO_MAX_SIDE, PHOTO_MAX_SIDE, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true }).catch(() => null);
  if (!photo) return null;
  const id = newId("freeFlyerPhoto");
  const path = freeFlyerPhotoPath(organizationId, id);
  if (!path) return null;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, photo.data);
  return { id, shape: photoShapeFor(photo.info.width, photo.info.height) };
}

/** Borra las fotos que ningún volante usa. Las de menos de un día pueden estar en un editor abierto. */
async function removeOrphanPhotos(organizationId: string): Promise<void> {
  const directory = resolveMediaFile(organizationId, PHOTO_DIR);
  const files = directory ? await readdir(directory).catch(() => []) : [];
  if (!directory || files.length === 0) return;
  const rows = await getDb().select({ designs: schema.freeFlyer.designs }).from(schema.freeFlyer)
    .where(scoped(schema.freeFlyer.organizationId, organizationId));
  const used = new Set(rows.flatMap((row) => row.designs.map((design) => `${design.photo}.jpg`)));
  for (const file of files) {
    if (used.has(file)) continue;
    const path = join(directory, file);
    const info = await stat(path).catch(() => null);
    if (info && Date.now() - info.mtimeMs > ORPHAN_AGE_MS) await unlink(path).catch(() => undefined);
  }
}

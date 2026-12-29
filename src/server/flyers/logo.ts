import { mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { FlyerArt } from "@/lib/flyer/layout";
import { BUSINESS_LOGO_ID } from "@/lib/flyer/model";
import type { FlyerLogo } from "@/lib/flyer/pen";
import { getBusinessSettings } from "@/server/business-settings";
import { trimLogo, tryLoadLogo } from "@/server/documents/pdf";
import { resolveMediaFile } from "@/server/media-path";

const LOGO_DIR = "flyer-logos";
const ORPHAN_AGE_MS = 86_400_000;
const LOGO_ID = /^flg_[\w-]{1,60}$/;

const logoPath = (organizationId: string, id: string) => (LOGO_ID.test(id) ? resolveMediaFile(organizationId, LOGO_DIR, `${id}.png`) : null);

/** Sin márgenes, en PNG y de un tamaño que imprime bien. `null` si no es una imagen. */
async function normalize(bytes: Uint8Array): Promise<{ png: Uint8Array; ratio: number; light: boolean } | null> {
  const { default: sharp } = await import("sharp");
  try {
    const { data, info } = await sharp((await trimLogo(bytes)) ?? bytes, { limitInputPixels: 60_000_000 }).rotate().ensureAlpha()
      .resize(1200, 1200, { fit: "inside", withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
    const pixels = await sharp(data).resize(64, 64, { fit: "inside" }).raw().toBuffer();
    let ink = 0, pale = 0, clear = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3]! < 128) { clear += 1; continue; }
      ink += 1;
      if (Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) > 215) pale += 1;
    }
    // Solo cuenta como clara si además su fondo es transparente.
    return { png: new Uint8Array(data), ratio: Math.min(20, Math.max(0.05, info.width / info.height)), light: clear > ink * 0.1 && ink > 0 && pale / ink > 0.85 };
  } catch {
    return null;
  }
}

async function businessLogoFile(organizationId: string) {
  const { logoUrl } = await getBusinessSettings(organizationId);
  const loaded = await tryLoadLogo(logoUrl, organizationId);
  return loaded && normalize(loaded.data);
}

/** El logo de Datos de empresa, listo para el volante. `null` si no hay. */
export async function businessFlyerLogo(organizationId: string): Promise<FlyerLogo | null> {
  const logo = await businessLogoFile(organizationId);
  return logo && { id: BUSINESS_LOGO_ID, ratio: logo.ratio, light: logo.light };
}

export async function readFlyerLogo(organizationId: string, id: string): Promise<Uint8Array | null> {
  if (id === BUSINESS_LOGO_ID) return (await businessLogoFile(organizationId))?.png ?? null;
  const path = logoPath(organizationId, id);
  return path ? readFile(path).then((bytes) => new Uint8Array(bytes), () => null) : null;
}

/** Los logos que piden estos volantes, para el PDF. */
export async function flyerLogoFiles(organizationId: string, arts: FlyerArt[]): Promise<Map<string, Uint8Array>> {
  const ids = [...new Set(arts.flatMap((art) => (art.logo ? [art.logo.id] : [])))];
  const files = await Promise.all(ids.map(async (id) => [id, await readFlyerLogo(organizationId, id)] as const));
  return new Map(files.flatMap(([id, png]) => (png ? [[id, png] as const] : [])));
}

export async function saveFlyerLogo(organizationId: string, bytes: Uint8Array): Promise<FlyerLogo | null> {
  const { default: sharp } = await import("sharp");
  const format = (await sharp(bytes).metadata().catch(() => null))?.format;
  const logo = format && ["png", "jpeg", "webp"].includes(format) ? await normalize(bytes) : null;
  if (!logo) return null;
  const id = newId("flyerLogo");
  const path = logoPath(organizationId, id);
  if (!path) return null;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, logo.png);
  await removeOrphanLogos(organizationId).catch(() => undefined);
  return { id, ratio: logo.ratio, light: logo.light };
}

/** Borra los que ya no usa ningún volante ni plantilla. Los de menos de un día pueden estar en un editor abierto. */
async function removeOrphanLogos(organizationId: string): Promise<void> {
  const directory = resolveMediaFile(organizationId, LOGO_DIR);
  const files = directory ? await readdir(directory).catch(() => []) : [];
  const old: string[] = [];
  for (const file of files) {
    const info = await stat(join(directory!, file)).catch(() => null);
    if (info && Date.now() - info.mtimeMs > ORPHAN_AGE_MS) old.push(file);
  }
  if (old.length === 0) return;
  const { freeFlyer, flyerTemplate, productFlyer } = schema;
  const db = getDb();
  const rows = await Promise.all([
    db.select({ data: freeFlyer.designs }).from(freeFlyer).where(scoped(freeFlyer.organizationId, organizationId)),
    db.select({ data: flyerTemplate.style }).from(flyerTemplate).where(scoped(flyerTemplate.organizationId, organizationId)),
    db.select({ data: productFlyer.edits }).from(productFlyer).where(scoped(productFlyer.organizationId, organizationId)),
  ]);
  const used = JSON.stringify(rows);
  for (const file of old) if (!used.includes(`"${file.replace(/\.png$/, "")}"`)) await unlink(join(directory!, file)).catch(() => undefined);
}

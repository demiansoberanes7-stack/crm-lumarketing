import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import sharp from "sharp";
import { resolveMediaFile } from "@/server/media-path";

/**
 * Versiones para mostrar. Viven en `<negocio>/derived/<medida>/…`, aparte de los
 * originales: se pueden borrar todas y se vuelven a crear al pedirlas. Nunca se
 * escribe sobre un original.
 */
export const DERIVED_DIR = "derived";
export const VARIANTS = {
  thumb: { side: 360, quality: 72 },
  preview: { side: 1280, quality: 80 },
  /** Para PDF, WhatsApp y redes: JPEG derecho y de peso razonable. */
  doc: { side: 1600, quality: 86 },
} as const;
export type Variant = keyof typeof VARIANTS;

export const isVariant = (value: string | null): value is Variant => value !== null && Object.hasOwn(VARIANTS, value);

/** El mismo tope que ya usa la versión de pantalla: arriba de esto se entrega lo que haya. */
const MAX_PIXELS = 50_000_000;
/** Decodificar una foto de 12 MP ocupa ~50 MB: de una en una por proceso no se dispara la memoria. */
const CONCURRENCY = 2;
const MAX_WAITING = 40;

export const variantStoragePath = (storagePath: string, variant: Variant) => `${DERIVED_DIR}/${variant}/${storagePath}.${variant === "doc" ? "jpg" : "webp"}`;

let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(work: () => Promise<T>): Promise<T | null> {
  if (active >= CONCURRENCY) {
    if (waiting.length >= MAX_WAITING) return null;
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else active += 1;
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    // El turno pasa directo al siguiente: `active` no cambia.
    if (next) next();
    else active -= 1;
  }
}

/** Diez peticiones de la misma miniatura hacen un solo trabajo. */
const inFlight = new Map<string, Promise<string | null>>();

/** Ruta absoluta de la versión pedida, creándola si falta. `null`: no se puede, se entrega el original. */
export async function ensureVariant(organizationId: string, storagePath: string, variant: Variant): Promise<string | null> {
  const source = resolveMediaFile(organizationId, ...storagePath.split("/"));
  const target = resolveMediaFile(organizationId, ...variantStoragePath(storagePath, variant).split("/"));
  if (!source || !target) return null;
  const [original, existing] = await Promise.all([stat(source).catch(() => null), stat(target).catch(() => null)]);
  if (!original?.isFile()) return null;
  // Si el original se volvió a escribir después, la versión ya no le corresponde.
  if (existing?.size && existing.mtimeMs >= original.mtimeMs) return target;
  const running = inFlight.get(target);
  if (running) return running;
  const work = slot(() => create(source, target, variant)).catch(() => null).finally(() => inFlight.delete(target));
  inFlight.set(target, work);
  return work;
}

async function create(source: string, target: string, variant: Variant): Promise<string | null> {
  const { side, quality } = VARIANTS[variant];
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    // Se lee desde la ruta: el original no pasa entero por la memoria de Node.
    const image = sharp(source, { failOn: "error", limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize({ width: side, height: side, fit: "inside", withoutEnlargement: true });
    const data = await (variant === "doc"
      ? image.flatten({ background: "#ffffff" }).jpeg({ quality, mozjpeg: true })
      : image.webp({ quality, effort: 3, smartSubsample: true })).toBuffer();
    await mkdir(dirname(target), { recursive: true });
    await writeFile(temporary, data, { flag: "wx", mode: 0o600 });
    await rename(temporary, target);
    return target;
  } catch {
    // Un archivo dañado o que no es imagen no es una falla del sistema.
    return null;
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

/**
 * La foto para un PDF o un envío. Los originales se guardan tal como salieron de
 * la cámara: pueden pesar 20 MB y venir girados, y ni los PDF ni WhatsApp leen
 * esa marca de giro. Una foto que ya sirve tal cual se entrega sin convertir.
 */
export async function documentPhoto(organizationId: string, storagePath: string, mimeType: string | null): Promise<{ data: Buffer; mimeType: string; converted: boolean } | null> {
  const original = resolveMediaFile(organizationId, ...storagePath.split("/"));
  if (!original) return null;
  const mime = mimeType ?? "application/octet-stream";
  const info = mime === "image/gif" ? null : await sharp(original).metadata().catch(() => null);
  const fits = !info || (mime !== "image/webp" && Math.max(info.width, info.height) <= VARIANTS.doc.side && (info.orientation ?? 1) === 1);
  const converted = fits ? null : await ensureVariant(organizationId, storagePath, "doc");
  const data = await readFile(converted ?? original).catch(() => null);
  return data && { data, mimeType: converted ? "image/jpeg" : mime, converted: converted !== null };
}

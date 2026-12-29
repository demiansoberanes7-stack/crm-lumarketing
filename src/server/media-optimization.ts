import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import sharp from "sharp";
import { sniffProductImage } from "@/lib/product-images";
import { resolveMediaFile } from "@/server/media-path";
import { recordDiagnostic } from "@/server/diagnostics/logger";

/** Un JPEG se reduce mientras se lee; lo demás se abre entero en memoria. */
const MAX_JPEG_PIXELS = 50_000_000;
const MAX_OPTIMIZED_PIXELS = 16_000_000;
const DISPLAY_MAX_SIDE = 2_560;

export function optimizedWebpStoragePath(storagePath: string): string {
  return `${storagePath}.optimized.webp`;
}

/** Preserve the upload; store a browser-sized WebP beside it. */
export async function writeOptimizedWebp(
  organizationId: string,
  storagePath: string,
  input: Uint8Array,
  inputMime?: string | null
): Promise<{ storagePath: string; bytes: number; width: number; height: number } | null> {
  const source = resolveMediaFile(organizationId, ...storagePath.split("/"));
  const outputStoragePath = optimizedWebpStoragePath(storagePath);
  const output = resolveMediaFile(organizationId, ...outputStoragePath.split("/"));
  if (!source || !output || input.byteLength === 0) return null;
  const sniffed = sniffProductImage(input);
  const svgPrefix = Buffer.from(input.subarray(0, Math.min(input.byteLength, 2048))).toString("utf8").trimStart();
  const isSvg = /^<\?xml[\s\S]*?<svg\b/i.test(svgPrefix) || /^<svg\b/i.test(svgPrefix);
  const declaredImage = (inputMime ?? "").split(";")[0]!.trim().toLowerCase().startsWith("image/");
  if ((!sniffed && !isSvg && !declaredImage) || sniffed?.mime === "image/webp") return null;

  const maxPixels = sniffed?.mime === "image/jpeg" ? MAX_JPEG_PIXELS : MAX_OPTIMIZED_PIXELS;
  const startedAt = performance.now();
  try {
    const image = sharp(Buffer.from(input), {
      animated: true,
      failOn: "error",
      limitInputPixels: maxPixels,
    });
    const metadata = await image.metadata();
    if (!metadata.format || !["jpeg", "png", "gif", "webp", "svg", "avif", "heif", "tiff", "bmp"].includes(metadata.format)) return null;
    if (metadata.format === "webp") return null;
    if (metadata.width && metadata.height && metadata.width * metadata.height > maxPixels) return null;

    // Sin esto, una foto tomada con el teléfono de lado se veía acostada.
    if ((metadata.orientation ?? 1) > 1) image.rotate();
    const { data, info } = await image
      .resize({ width: DISPLAY_MAX_SIDE, height: DISPLAY_MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 84, alphaQuality: 90, effort: 4, smartSubsample: true })
      .toBuffer({ resolveWithObject: true });
    if (data.byteLength === 0 || !info.width || !info.height) return null;

    await mkdir(dirname(output), { recursive: true });
    const temporary = `${output}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, data, { flag: "wx", mode: 0o600 });
      await rename(temporary, output);
    } finally {
      await rm(temporary, { force: true }).catch(() => undefined);
    }
    return { storagePath: outputStoragePath, bytes: data.byteLength, width: info.width, height: info.height };
  } catch (error) {
    await recordDiagnostic({
      organizationId,
      source: "media_optimization",
      code: "media_failed",
      severity: "warning",
      error,
      metadata: { operation: "webp_sidecar", durationMs: Math.round(performance.now() - startedAt) },
    }).catch(() => undefined);
    return null;
  }
}

export async function readOptimizedWebp(organizationId: string, storagePath: string): Promise<Buffer | null> {
  const optimized = resolveMediaFile(organizationId, ...optimizedWebpStoragePath(storagePath).split("/"));
  if (!optimized) return null;
  try {
    return await readFile(optimized);
  } catch {
    return null;
  }
}

export function acceptsWebp(accept: string | null | undefined): boolean {
  return (accept ?? "").split(",").some((entry) => {
    const [type, ...parameters] = entry.trim().toLowerCase().split(";");
    if (type !== "image/webp") return false;
    const quality = parameters.map((parameter) => parameter.trim()).find((parameter) => parameter.startsWith("q="));
    return !quality || Number(quality.slice(2)) > 0;
  });
}

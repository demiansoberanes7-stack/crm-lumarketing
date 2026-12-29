import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nanoid } from "nanoid";
import { sniffProductImage } from "@/lib/product-images";
import { mediaRootDir } from "@/server/media-path";
import { writeOptimizedWebp } from "@/server/media-optimization";

export const ADVISOR_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** Guarda la foto o el logotipo de un asesor en su carpeta. `null` si no es una imagen válida. */
export async function saveAdvisorImage(organizationId: string, userId: string, kind: "photo" | "logo", bytes: Buffer): Promise<{ path: string; url: string } | null> {
  const sniffed = sniffProductImage(bytes);
  if (!sniffed || !["image/jpeg", "image/png", "image/webp"].includes(sniffed.mime) || (kind === "logo" && sniffed.mime === "image/webp")) return null;
  const ext = sniffed.mime === "image/jpeg" ? "jpg" : sniffed.mime === "image/png" ? "png" : "webp";
  const filename = `${kind === "logo" ? "logo-advisor" : "photo-advisor"}-${nanoid(12)}.${ext}`;
  const ownerKey = createHash("sha256").update(userId).digest("hex").slice(0, 16);
  const path = kind === "photo" ? `advisor/${ownerKey}/${filename}` : filename;
  const dir = join(mediaRootDir(), organizationId, ...(kind === "photo" ? ["advisor", ownerKey] : []));
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, filename), bytes);
  await writeOptimizedWebp(organizationId, path, bytes, sniffed.mime);
  return { path, url: `/api/media/public/${organizationId}/${path}` };
}

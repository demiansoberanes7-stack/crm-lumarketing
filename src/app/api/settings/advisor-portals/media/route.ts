import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nanoid } from "nanoid";
import { withPermission, requireAdvisorSettingsModule } from "@/lib/api";
import { sniffProductImage } from "@/lib/product-images";
import { mediaRootDir } from "@/server/media-path";
import { writeOptimizedWebp } from "@/server/media-optimization";

export const dynamic = "force-dynamic";
const MAX_BYTES = 5 * 1024 * 1024;

export const POST = withPermission("settings:access", async (session, req: Request) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/portales");
  if (blocked) return blocked;
  const declaredLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BYTES + 512 * 1024) {
    return Response.json({ error: { message: "La imagen no puede superar 5 MB." } }, { status: 413 });
  }
  const form = await req.formData();
  const file = form.get("file");
  const kind = form.get("kind");
  if (!(file instanceof File) || (kind !== "photo" && kind !== "logo")) {
    return Response.json({ error: { message: "Selecciona una foto o logotipo." } }, { status: 422 });
  }
  if (file.size > MAX_BYTES) return Response.json({ error: { message: "La imagen no puede superar 5 MB." } }, { status: 413 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const sniffed = sniffProductImage(bytes);
  if (!sniffed || !["image/jpeg", "image/png", "image/webp"].includes(sniffed.mime) || (kind === "logo" && sniffed.mime === "image/webp")) {
    return Response.json({ error: { message: "Usa una imagen PNG o JPG; la foto también acepta WebP." } }, { status: 422 });
  }
  const ext = sniffed.mime === "image/jpeg" ? "jpg" : sniffed.mime === "image/png" ? "png" : "webp";
  const filename = `${kind === "logo" ? "logo-advisor" : "photo-advisor"}-${nanoid(12)}.${ext}`;
  const relativePath = kind === "photo" ? `advisor/${filename}` : filename;
  const dir = join(mediaRootDir(), session.organizationId, ...(kind === "photo" ? ["advisor"] : []));
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, filename), bytes);
  await writeOptimizedWebp(session.organizationId, relativePath, bytes, sniffed.mime);
  return Response.json({ ok: true, path: relativePath });
});
